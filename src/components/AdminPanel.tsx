"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Calendar,
  FolderCheck,
  Plus,
  RefreshCw,
  Settings,
  Users,
} from "lucide-react";
import {
  CALL_STATUSES,
  type AssignmentHistoryEntry,
  type BookingRecord,
  type CallStatus,
  type CustomerNotification,
  type LeaveKind,
  type Poc,
  type PocLeave,
  type SchedulingConfig,
  type StatusHistoryEntry,
} from "@/lib/types";

interface AdminBookingRow extends BookingRecord {
  poc_name: string | null;
  poc_status: string | null;
  needs_reassignment: boolean;
  auto_reassigned_from?: string | null;
  auto_reassign_reason?: string | null;
}

interface AdminPocRow extends Omit<Poc, "password"> {
  stats: {
    total_assigned: number;
    pending_count: number;
    completed_count: number;
  };
}

const WEEKDAYS = [
  { day: 0, label: "Sun" },
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
];

function format12h(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function formatDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0));
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(dt);
}

function formatTimestamp(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

function statusBadgeClass(status: CallStatus): string {
  switch (status) {
    case "Scheduled":
      return "bg-slate-100 text-slate-700";
    case "Pending":
      return "bg-amber-100 text-amber-800";
    case "Contacted":
      return "bg-sky-100 text-sky-800";
    case "Follow-up Required":
      return "bg-indigo-100 text-indigo-800";
    case "Completed":
      return "bg-emerald-100 text-emerald-800";
    case "Not Reachable":
    case "Cancelled":
      return "bg-rose-100 text-rose-800";
  }
}

export function AdminPanel() {
  const router = useRouter();
  const [tab, setTab] = useState<"calls" | "pocs" | "config">("calls");
  const [bookings, setBookings] = useState<AdminBookingRow[]>([]);
  const [pocs, setPocs] = useState<AdminPocRow[]>([]);
  const [leaves, setLeaves] = useState<PocLeave[]>([]);
  const [config, setConfig] = useState<SchedulingConfig | null>(null);

  // Admin mark-leave modal
  const [leaveModalPoc, setLeaveModalPoc] = useState<AdminPocRow | null>(null);
  const [leaveStart, setLeaveStart] = useState(() =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
      new Date()
    )
  );
  const [leaveEnd, setLeaveEnd] = useState(() =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
      new Date()
    )
  );
  const [leaveKind, setLeaveKind] = useState<LeaveKind>("full");
  const [leaveReason, setLeaveReason] = useState("Sick Leave");

  // Filters (Section 5.1)
  const [dateFilter, setDateFilter] = useState("");
  const [pocFilter, setPocFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [searchFilter, setSearchFilter] = useState("");

  // Detail & Reassign Modal
  const [detailBooking, setDetailBooking] = useState<AdminBookingRow | null>(
    null
  );
  const [statusHistory, setStatusHistory] = useState<StatusHistoryEntry[]>([]);
  const [assignmentHistory, setAssignmentHistory] = useState<
    AssignmentHistoryEntry[]
  >([]);
  const [notifications, setNotifications] = useState<CustomerNotification[]>(
    []
  );
  const [reassignTargetPoc, setReassignTargetPoc] = useState("");

  // Add/Edit POC Modal
  const [showPocModal, setShowPocModal] = useState(false);
  const [editingPocId, setEditingPocId] = useState<string | null>(null);
  const [pocForm, setPocForm] = useState({
    name: "",
    mobile: "",
    email: "",
    username: "",
    password: "",
    status: "Active" as "Active" | "Inactive",
  });
  const [pocFormError, setPocFormError] = useState<string | null>(null);

  // Holidays add
  const [newHolidayDate, setNewHolidayDate] = useState("");
  const [newHolidayName, setNewHolidayName] = useState("");
  const [banner, setBanner] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const params = new URLSearchParams();
    if (dateFilter) params.set("date", dateFilter);
    if (pocFilter !== "All") params.set("pocId", pocFilter);
    if (statusFilter !== "All") params.set("status", statusFilter);
    if (searchFilter.trim()) params.set("search", searchFilter.trim());

    const [bkRes, pocRes, cfgRes] = await Promise.all([
      fetch(`/api/callbacks?${params.toString()}`),
      fetch("/api/pocs"),
      fetch("/api/config"),
    ]);
    const bkData = await bkRes.json();
    const pocData = await pocRes.json();
    const cfgData = await cfgRes.json();

    setBookings(bkData.bookings || []);
    setPocs(pocData.pocs || []);
    setLeaves(pocData.leaves || []);
    setConfig(cfgData.config || null);
  }, [dateFilter, pocFilter, statusFilter, searchFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activePocs = pocs.filter((p) => p.status === "Active");
  const flaggedForReassign = bookings.filter((b) => b.needs_reassignment);

  const openDetailModal = async (bk: AdminBookingRow) => {
    setDetailBooking(bk);
    setReassignTargetPoc(
      bk.poc_id && activePocs.some((p) => p.id === bk.poc_id)
        ? bk.poc_id
        : activePocs[0]?.id || ""
    );
    const res = await fetch(`/api/callbacks/${bk.id}`);
    const data = await res.json();
    if (data.ok) {
      setStatusHistory(data.statusHistory || []);
      setAssignmentHistory(data.assignmentHistory || []);
      setNotifications(data.notifications || []);
    }
  };

  const handleReassign = async (bookingId: string, targetPocId: string) => {
    if (!targetPocId) return;
    const res = await fetch(`/api/callbacks/${bookingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reassign",
        pocId: targetPocId,
        assignedBy: "Admin",
      }),
    });
    if (res.ok) {
      setBanner("Consultant reassigned (booking date & time unchanged).");
      await loadAll();
      if (detailBooking?.id === bookingId) {
        await openDetailModal({ ...detailBooking, poc_id: targetPocId });
      }
    }
  };

  const handleSavePoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setPocFormError(null);
    const url = editingPocId ? `/api/pocs/${editingPocId}` : "/api/pocs";
    const method = editingPocId ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pocForm),
    });
    const data = await res.json();
    if (!res.ok) {
      setPocFormError(data.message || "Could not save POC.");
      return;
    }
    setShowPocModal(false);
    setBanner(
      editingPocId
        ? "POC updated."
        : "POC added — included in future Round-Robin cycles."
    );
    loadAll();
  };

  const handleTogglePocStatus = async (poc: AdminPocRow) => {
    const nextStatus = poc.status === "Active" ? "Inactive" : "Active";
    await fetch(`/api/pocs/${poc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    setBanner(
      nextStatus === "Active"
        ? `${poc.name} activated for future slots.`
        : `${poc.name} deactivated. Future bookings on their schedule are flagged for reassignment.`
    );
    loadAll();
  };

  const handleSaveConfig = async () => {
    if (!config) return;
    await fetch("/api/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });
    setBanner("Scheduling configuration saved.");
    loadAll();
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab("calls")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === "calls"
                ? "bg-teal-700 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Calendar className="h-4 w-4" />
            Scheduled Calls ({bookings.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("pocs")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === "pocs"
                ? "bg-teal-700 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Users className="h-4 w-4" />
            POC Management ({pocs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("config")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === "config"
                ? "bg-teal-700 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Settings className="h-4 w-4" />
            Scheduling Config
          </button>
        </div>

        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="font-bold text-teal-700"
          >
            ✕
          </button>
        </div>
      )}

      {/* TAB 1: SCHEDULED CALLS DASHBOARD */}
      {tab === "calls" && (
        <div className="space-y-5">
          {flaggedForReassign.length > 0 && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Bookings Requiring Reassignment ({flaggedForReassign.length})
              </div>
              {flaggedForReassign.map((bk) => (
                <div
                  key={bk.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2 border border-amber-200 text-xs"
                >
                  <span>
                    <strong className="font-mono">{bk.booking_code}</strong> ·{" "}
                    {bk.customer_name} ({formatDateLabel(bk.slot_date)}{" "}
                    {format12h(bk.slot_time)}) — Assigned POC inactive
                  </span>
                  {activePocs.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value)
                          handleReassign(bk.id, e.target.value);
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                    >
                      <option value="" disabled>
                        Reassign to Active POC...
                      </option>
                      {activePocs.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="border-b border-slate-200 p-4 flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                placeholder="Search customer name, mobile, LG-XXXX..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs w-64"
              />
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <select
                value={pocFilter}
                onChange={(e) => setPocFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="All">All POCs</option>
                {pocs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.status})
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="All">All Statuses</option>
                {CALL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              {(dateFilter ||
                pocFilter !== "All" ||
                statusFilter !== "All" ||
                searchFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFilter("");
                    setPocFilter("All");
                    setStatusFilter("All");
                    setSearchFilter("");
                  }}
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Clear Filters
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="p-3">Booking ID</th>
                    <th className="p-3">Customer Name</th>
                    <th className="p-3">Mobile Number</th>
                    <th className="p-3">Scheduled Date</th>
                    <th className="p-3">Scheduled Time</th>
                    <th className="p-3">Assigned POC</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bookings.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="p-8 text-center text-slate-500"
                      >
                        No scheduled bookings match these filters.
                      </td>
                    </tr>
                  ) : (
                    bookings.map((bk) => (
                      <tr key={bk.id} className="hover:bg-slate-50">
                        <td className="p-3 font-mono font-bold text-slate-900">
                          {bk.booking_code}
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              {bk.customer_name}
                            </span>
                            {bk.is_duplicate === 1 && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                Possible Duplicate
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 font-mono text-slate-700">
                          {bk.customer_mobile}
                        </td>
                        <td className="p-3 text-slate-700">
                          {formatDateLabel(bk.slot_date)}
                        </td>
                        <td className="p-3 tabular-nums font-medium text-slate-900">
                          {format12h(bk.slot_time)}
                        </td>
                        <td className="p-3">
                          <span className="font-medium text-slate-900">
                            {bk.poc_name || "Unassigned"}
                          </span>
                          {bk.auto_reassigned_from && (
                            <span
                              title={bk.auto_reassign_reason || undefined}
                              className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800"
                            >
                              Auto-Reassigned (from {bk.auto_reassigned_from})
                            </span>
                          )}
                          {bk.needs_reassignment && (
                            <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                              {bk.poc_id ? "POC Inactive" : "Unassigned"}
                            </span>
                          )}
                        </td>
                        <td className="p-3">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(
                              bk.status
                            )}`}
                          >
                            {bk.status}
                          </span>
                        </td>
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => openDetailModal(bk)}
                            className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            View / Reassign
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: POC MANAGEMENT */}
      {tab === "pocs" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                POC Management ({pocs.length})
              </h2>
              <p className="text-xs text-slate-500">
                Active POCs provide slot capacity and receive bookings via
                Round-Robin.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingPocId(null);
                setPocForm({
                  name: "",
                  mobile: "",
                  email: "",
                  username: "",
                  password: "",
                  status: "Active",
                });
                setPocFormError(null);
                setShowPocModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              Add POC
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {pocs.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {p.name}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {p.mobile}
                      {p.email ? ` · ${p.email}` : ""}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Login: <code className="font-mono">{p.username}</code>
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      p.status === "Active"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {p.status}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-100 p-2.5 text-center text-xs">
                  <div>
                    <div className="text-[10px] text-slate-500">Assigned</div>
                    <div className="font-bold text-slate-900">
                      {p.stats.total_assigned}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Pending</div>
                    <div className="font-bold text-amber-700">
                      {p.stats.pending_count}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Completed</div>
                    <div className="font-bold text-emerald-700">
                      {p.stats.completed_count}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPocFilter(p.id);
                      setTab("calls");
                    }}
                    className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    View Bookings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPocId(p.id);
                      setPocForm({
                        name: p.name,
                        mobile: p.mobile,
                        email: p.email || "",
                        username: p.username,
                        password: "",
                        status: p.status,
                      });
                      setPocFormError(null);
                      setShowPocModal(true);
                    }}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLeaveModalPoc(p);
                      setLeaveReason("Sick Leave");
                    }}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Mark Leave
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTogglePocStatus(p)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                      p.status === "Active"
                        ? "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                        : "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    }`}
                  >
                    {p.status === "Active" ? "Deactivate" : "Activate"}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {leaves.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
              <h3 className="text-sm font-bold text-slate-900">
                Active & Upcoming Leaves ({leaves.length})
              </h3>
              <div className="divide-y divide-slate-100">
                {leaves.map((lv) => {
                  const pocName =
                    pocs.find((p) => p.id === lv.poc_id)?.name || lv.poc_id;
                  return (
                    <div
                      key={lv.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                    >
                      <span>
                        <strong>{pocName}</strong> · {lv.start_date}
                        {lv.end_date !== lv.start_date
                          ? ` → ${lv.end_date}`
                          : ""}{" "}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                          {lv.kind}
                        </span>{" "}
                        · {lv.reason}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/pocs/${lv.poc_id}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              action: "cancel_leave",
                              leaveId: lv.id,
                            }),
                          });
                          setBanner(
                            `Cancelled leave for ${pocName}. Eligible for new assignments.`
                          );
                          loadAll();
                        }}
                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel Leave
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SCHEDULING CONFIGURATION (Section 5.3) */}
      {tab === "config" && config && (
        <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Scheduling Configuration
              </h2>
              <p className="text-xs text-slate-500">
                Controls which dates and time slots customers can book.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveConfig}
              className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Save Config
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Business Days
            </label>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((wd) => {
                const active = config.businessDays.includes(wd.day);
                return (
                  <button
                    key={wd.day}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? config.businessDays.filter((d) => d !== wd.day)
                        : [...config.businessDays, wd.day].sort();
                      setConfig({ ...config, businessDays: next });
                    }}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold border transition ${
                      active
                        ? "border-teal-700 bg-teal-700 text-white"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    {wd.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 font-medium mb-1">
                Start Time (IST)
              </label>
              <input
                type="time"
                value={config.startTime}
                onChange={(e) =>
                  setConfig({ ...config, startTime: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">
                End Time (IST)
              </label>
              <input
                type="time"
                value={config.endTime}
                onChange={(e) =>
                  setConfig({ ...config, endTime: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">
                Slot Duration
              </label>
              <select
                value={config.slotDurationMin}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    slotDurationMin: Number(e.target.value) as 15 | 30 | 60,
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={60}>60 minutes</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 font-medium mb-1">
                Booking Window (days)
              </label>
              <input
                type="number"
                min={1}
                max={30}
                value={config.bookingWindowDays}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    bookingWindowDays: Number(e.target.value),
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-2.5">
            <label className="block text-xs font-semibold text-slate-700">
              Holidays (Slots unavailable)
            </label>
            <div className="flex flex-wrap gap-2">
              {config.holidays.map((h) => (
                <span
                  key={h.date}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs"
                >
                  {h.date} · {h.name}
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        holidays: config.holidays.filter(
                          (x) => x.date !== h.date
                        ),
                      })
                    }
                    className="font-bold text-rose-600"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2 text-xs">
              <input
                type="date"
                value={newHolidayDate}
                onChange={(e) => setNewHolidayDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
              <input
                type="text"
                placeholder="Holiday name"
                value={newHolidayName}
                onChange={(e) => setNewHolidayName(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
              <button
                type="button"
                onClick={() => {
                  if (newHolidayDate && newHolidayName) {
                    setConfig({
                      ...config,
                      holidays: [
                        ...config.holidays,
                        { date: newHolidayDate, name: newHolidayName },
                      ],
                    });
                    setNewHolidayDate("");
                    setNewHolidayName("");
                  }
                }}
                className="rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-white"
              >
                Add
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View / Reassign Modal */}
      {detailBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <span className="font-mono text-xs font-bold text-teal-700">
                  {detailBooking.booking_code}
                </span>
                <h3 className="text-lg font-bold text-slate-900">
                  {detailBooking.customer_name} ({detailBooking.customer_mobile}
                  )
                </h3>
                <p className="text-xs text-slate-500">
                  {formatDateLabel(detailBooking.slot_date)} at{" "}
                  {format12h(detailBooking.slot_time)} IST
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailBooking(null)}
                className="text-xs font-semibold text-slate-500"
              >
                Close
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-2">
              <div className="space-y-1">
                <div>
                  <span className="text-slate-500">Email:</span>{" "}
                  {detailBooking.customer_email || "—"}
                </div>
                <div>
                  <span className="text-slate-500">Loan Requirement:</span>{" "}
                  {detailBooking.loan_requirement || "—"}
                </div>
                <div>
                  <span className="text-slate-500">Status:</span>{" "}
                  <strong>{detailBooking.status}</strong>
                </div>
              </div>
              <div className="pt-1 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    const params = new URLSearchParams({
                      name: detailBooking.customer_name,
                      mobile: detailBooking.customer_mobile,
                      bookingId: detailBooking.id,
                    });
                    if (detailBooking.customer_email) {
                      params.set("email", detailBooking.customer_email);
                    }
                    if (detailBooking.loan_requirement) {
                      params.set(
                        "loanRequirement",
                        detailBooking.loan_requirement
                      );
                    }
                    setDetailBooking(null);
                    router.push(`/document-collection?${params.toString()}`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-50 border border-teal-200 px-3 py-1.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                >
                  <FolderCheck className="h-3.5 w-3.5" />
                  Collect / View Customer Documents
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="text-xs font-bold text-slate-800">
                Manual Assignment / Reassignment
              </div>
              <div className="flex gap-2">
                <select
                  value={reassignTargetPoc}
                  onChange={(e) => setReassignTargetPoc(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="">Select Active POC</option>
                  {activePocs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!reassignTargetPoc}
                  onClick={() =>
                    handleReassign(detailBooking.id, reassignTargetPoc)
                  }
                  className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  Update Owner
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-bold text-slate-700">
                Assignment History
              </div>
              {assignmentHistory.map((ah) => (
                <div
                  key={ah.id}
                  className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-[11px]"
                >
                  <div className="flex justify-between font-semibold text-slate-800">
                    <span>
                      {ah.from_poc_name ? `${ah.from_poc_name} → ` : ""}
                      {ah.to_poc_name || "Unassigned"}
                    </span>
                    <span className="text-slate-400">
                      {formatTimestamp(ah.assigned_at)}
                    </span>
                  </div>
                  <div className="text-slate-500">
                    {ah.reason} · By {ah.assigned_by}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-bold text-slate-700">
                Status & Notes History
              </div>
              {statusHistory.map((sh) => (
                <div
                  key={sh.id}
                  className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-[11px]"
                >
                  <div className="flex justify-between font-semibold text-slate-800">
                    <span>
                      {sh.from_status ? `${sh.from_status} → ` : ""}
                      {sh.to_status}
                    </span>
                    <span className="text-slate-400">
                      {formatTimestamp(sh.changed_at)}
                    </span>
                  </div>
                  {sh.note && (
                    <p className="text-slate-600 mt-0.5">{sh.note}</p>
                  )}
                  <div className="text-slate-400">By {sh.changed_by}</div>
                </div>
              ))}
            </div>

            {notifications.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-700">
                  Customer Notifications Sent
                </div>
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-lg bg-teal-50 border border-teal-100 px-3 py-2 text-[11px] text-teal-950"
                  >
                    <div className="font-semibold">{n.message}</div>
                    <div className="text-[10px] text-teal-700 mt-0.5">
                      To {n.recipient_mobile} · {formatTimestamp(n.created_at)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin Mark Leave Modal */}
      {leaveModalPoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-3">
            <h3 className="text-base font-bold text-slate-900">
              Mark Sick / On Leave ({leaveModalPoc.name})
            </h3>
            <p className="text-xs text-slate-500">
              Future uncompleted bookings inside this leave period will
              automatically reassign to available POCs (or Unassigned if none
              are free).
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">Start Date</label>
                <input
                  type="date"
                  value={leaveStart}
                  onChange={(e) => setLeaveStart(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">End Date</label>
                <input
                  type="date"
                  value={leaveEnd}
                  onChange={(e) => setLeaveEnd(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>
            <select
              value={leaveKind}
              onChange={(e) => setLeaveKind(e.target.value as LeaveKind)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="full">Full Day</option>
              <option value="half_am">Half Day (Morning &lt; 1:30 PM)</option>
              <option value="half_pm">Half Day (Afternoon ≥ 1:30 PM)</option>
            </select>
            <input
              type="text"
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              placeholder="Reason (e.g. Sick Leave)"
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLeaveModalPoc(null)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await fetch(`/api/pocs/${leaveModalPoc.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "mark_leave",
                      startDate: leaveStart,
                      endDate: leaveEnd,
                      kind: leaveKind,
                      reason: leaveReason,
                      actor: "Admin",
                    }),
                  });
                  const data = await res.json();
                  setLeaveModalPoc(null);
                  if (res.ok) {
                    setBanner(
                      `Leave marked for ${leaveModalPoc.name}. Reassigned ${data.reassigned?.length || 0} bookings (${data.unassigned?.length || 0} unassigned).`
                    );
                    loadAll();
                  }
                }}
                className="rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Confirm Leave & Reassign
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit POC Modal */}
      {showPocModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSavePoc}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-3"
          >
            <h3 className="text-base font-bold text-slate-900">
              {editingPocId ? "Edit POC Details" : "Add New POC"}
            </h3>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Name *
                </label>
                <input
                  type="text"
                  required
                  value={pocForm.name}
                  onChange={(e) =>
                    setPocForm({ ...pocForm, name: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  required
                  value={pocForm.mobile}
                  onChange={(e) =>
                    setPocForm({ ...pocForm, mobile: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Email (optional)
                </label>
                <input
                  type="email"
                  value={pocForm.email}
                  onChange={(e) =>
                    setPocForm({ ...pocForm, email: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Login Username *
                  </label>
                  <input
                    type="text"
                    required
                    value={pocForm.username}
                    onChange={(e) =>
                      setPocForm({ ...pocForm, username: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    {editingPocId ? "New Password (optional)" : "Password *"}
                  </label>
                  <input
                    type="password"
                    required={!editingPocId}
                    value={pocForm.password}
                    onChange={(e) =>
                      setPocForm({ ...pocForm, password: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Status
                </label>
                <select
                  value={pocForm.status}
                  onChange={(e) =>
                    setPocForm({
                      ...pocForm,
                      status: e.target.value as "Active" | "Inactive",
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
            </div>

            {pocFormError && (
              <p className="text-xs text-rose-600">{pocFormError}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPocModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                {editingPocId ? "Save Changes" : "Create POC"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
