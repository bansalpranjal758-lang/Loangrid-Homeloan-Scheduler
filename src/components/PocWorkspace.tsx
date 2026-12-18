"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CalendarOff,
  Headset,
  History,
  LogOut,
  Phone,
  RefreshCw,
  User,
} from "lucide-react";
import {
  CALL_STATUSES,
  type BookingRecord,
  type CallStatus,
  type LeaveKind,
  type PocLeave,
  type StatusHistoryEntry,
} from "@/lib/types";

interface LoggedInPoc {
  id: string;
  name: string;
  mobile: string;
  email: string | null;
  username: string;
  status: "Active" | "Inactive";
}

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
    weekday: "short",
    day: "numeric",
    month: "short",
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

export function PocWorkspace() {
  const [poc, setPoc] = useState<LoggedInPoc | null>(null);
  const [username, setUsername] = useState("priya");
  const [password, setPassword] = useState("pass123");
  const [loginError, setLoginError] = useState<string | null>(null);

  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [leaves, setLeaves] = useState<PocLeave[]>([]);
  const [loading, setLoading] = useState(false);

  // Leave modal state
  const [showLeaveModal, setShowLeaveModal] = useState(false);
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

  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(
    null
  );
  const [statusHistory, setStatusHistory] = useState<StatusHistoryEntry[]>([]);
  const [nextStatus, setNextStatus] = useState<CallStatus>("Contacted");
  const [note, setNote] = useState("");
  const [followupDate, setFollowupDate] = useState("");
  const [followupTime, setFollowupTime] = useState("11:00");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const loadBookings = useCallback(async (pocId: string) => {
    setLoading(true);
    try {
      const [bkRes, pocRes] = await Promise.all([
        fetch(`/api/callbacks?pocId=${pocId}`),
        fetch("/api/pocs"),
      ]);
      const bkData = await bkRes.json();
      const pocData = await pocRes.json();
      setBookings(bkData.bookings || []);
      setLeaves(
        (pocData.leaves || []).filter((l: PocLeave) => l.poc_id === pocId)
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (poc) {
      loadBookings(poc.id);
    }
  }, [poc, loadBookings]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const res = await fetch("/api/poc-auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      setLoginError(data.message || "Login failed.");
      return;
    }
    setPoc(data.poc);
  };

  const openDetails = async (bk: BookingRecord) => {
    setSelectedBooking(bk);
    setNextStatus(bk.status);
    setFollowupDate(bk.followup_date || bk.slot_date);
    setFollowupTime(bk.followup_time || "11:00");
    setNote("");
    const res = await fetch(`/api/callbacks/${bk.id}`);
    const data = await res.json();
    if (data.ok) {
      setStatusHistory(data.statusHistory || []);
    }
  };

  const handleSaveStatus = async () => {
    if (!selectedBooking || !poc) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/callbacks/${selectedBooking.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_status",
          status: nextStatus,
          note,
          followupDate:
            nextStatus === "Follow-up Required" ? followupDate : undefined,
          followupTime:
            nextStatus === "Follow-up Required" ? followupTime : undefined,
          changedBy: poc.name,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setToast(
          `Updated ${selectedBooking.booking_code} to "${nextStatus}".`
        );
        setSelectedBooking(data.booking);
        setNote("");
        await loadBookings(poc.id);
        await openDetails(data.booking);
      }
    } finally {
      setSaving(false);
    }
  };

  if (!poc) {
    return (
      <div className="mx-auto max-w-md px-4 py-12">
        <form
          onSubmit={handleLogin}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-teal-50 p-2.5 text-teal-700">
              <Headset className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">POC Login</h1>
              <p className="text-xs text-slate-500">
                Sign in to view and manage your scheduled consultation calls.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-600">
            Demo POCs (password: <code className="font-mono">pass123</code>):{" "}
            {["priya", "aarav", "neha"].map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => {
                  setUsername(u);
                  setPassword("pass123");
                }}
                className="font-semibold text-teal-700 underline mr-2"
              >
                {u}
              </button>
            ))}
          </div>

          {loginError && <p className="text-xs text-rose-600">{loginError}</p>}

          <button
            type="submit"
            className="w-full rounded-xl bg-teal-700 py-2.5 text-sm font-bold text-white hover:bg-teal-800 transition"
          >
            Sign In
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-teal-50 p-2.5 text-teal-700">
            <User className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-slate-900">{poc.name}</h1>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  poc.status === "Active"
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-200 text-slate-600"
                }`}
              >
                {poc.status}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              My Scheduled Calls ({bookings.length})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowLeaveModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <CalendarOff className="h-3.5 w-3.5" />
            Mark Sick / Leave
          </button>
          <button
            type="button"
            onClick={() => loadBookings(poc.id)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setPoc(null);
              setSelectedBooking(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {leaves.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-amber-950">
            <strong>Your Leave:</strong>
            {leaves.map((lv) => (
              <span
                key={lv.id}
                className="inline-flex items-center gap-2 rounded-full bg-white px-2.5 py-0.5 border border-amber-200"
              >
                {lv.start_date}
                {lv.end_date !== lv.start_date ? ` → ${lv.end_date}` : ""} (
                {lv.kind}) · {lv.reason}
                <button
                  type="button"
                  onClick={async () => {
                    await fetch(`/api/pocs/${poc.id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "cancel_leave",
                        leaveId: lv.id,
                      }),
                    });
                    setToast(
                      "Leave cancelled — you are eligible for new bookings again."
                    );
                    loadBookings(poc.id);
                  }}
                  className="font-bold text-rose-600 hover:underline"
                >
                  Cancel Leave
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {toast && (
        <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900">
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="font-bold text-teal-700"
          >
            ✕
          </button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Scheduled Calls Table */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="p-3">Booking ID</th>
                  <th className="p-3">Customer</th>
                  <th className="p-3">Mobile</th>
                  <th className="p-3">Requirement</th>
                  <th className="p-3">Scheduled Date</th>
                  <th className="p-3">Time</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500">
                      Loading scheduled calls...
                    </td>
                  </tr>
                ) : bookings.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500">
                      No scheduled calls assigned to you.
                    </td>
                  </tr>
                ) : (
                  bookings.map((bk) => (
                    <tr
                      key={bk.id}
                      onClick={() => openDetails(bk)}
                      className={`cursor-pointer hover:bg-slate-50 ${
                        selectedBooking?.id === bk.id ? "bg-teal-50/60" : ""
                      }`}
                    >
                      <td className="p-3 font-mono font-bold text-slate-900">
                        {bk.booking_code}
                      </td>
                      <td className="p-3 font-semibold text-slate-900">
                        {bk.customer_name}
                      </td>
                      <td className="p-3 font-mono text-slate-700">
                        {bk.customer_mobile}
                      </td>
                      <td className="p-3 text-slate-600">
                        {bk.loan_requirement || "—"}
                      </td>
                      <td className="p-3 text-slate-700">
                        {formatDateLabel(bk.slot_date)}
                      </td>
                      <td className="p-3 tabular-nums font-medium text-slate-900">
                        {format12h(bk.slot_time)}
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
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Call Details & Status Update */}
        <div className="lg:col-span-5">
          {selectedBooking ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-bold text-teal-700">
                    {selectedBooking.booking_code}
                  </span>
                  <h2 className="text-lg font-bold text-slate-900">
                    {selectedBooking.customer_name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {formatDateLabel(selectedBooking.slot_date)} at{" "}
                    {format12h(selectedBooking.slot_time)} IST
                  </p>
                </div>
                <a
                  href={`tel:${selectedBooking.customer_mobile}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <Phone className="h-3.5 w-3.5" />
                  Call {selectedBooking.customer_mobile}
                </a>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
                <div>
                  <span className="text-slate-500">Email:</span>{" "}
                  {selectedBooking.customer_email || "Not provided"}
                </div>
                <div>
                  <span className="text-slate-500">Loan Requirement:</span>{" "}
                  {selectedBooking.loan_requirement || "Not provided"}
                </div>
                {selectedBooking.followup_date && (
                  <div>
                    <span className="text-slate-500">Scheduled Follow-up:</span>{" "}
                    <strong>
                      {selectedBooking.followup_date}{" "}
                      {selectedBooking.followup_time
                        ? format12h(selectedBooking.followup_time)
                        : ""}
                    </strong>
                  </div>
                )}
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Update Call Status
                </h3>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as CallStatus)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                >
                  {CALL_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>

                {nextStatus === "Follow-up Required" && (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        Follow-up Date
                      </label>
                      <input
                        type="date"
                        value={followupDate}
                        onChange={(e) => setFollowupDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        Follow-up Time
                      </label>
                      <input
                        type="time"
                        value={followupTime}
                        onChange={(e) => setFollowupTime(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                )}

                <textarea
                  rows={2}
                  placeholder="Add conversation notes..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveStatus}
                  className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {saving ? "Saving..." : "Save Status & Notes"}
                </button>
              </div>

              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <History className="h-3.5 w-3.5" />
                  Call & Status History
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {statusHistory.map((h) => (
                    <div
                      key={h.id}
                      className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-[11px]"
                    >
                      <div className="flex justify-between font-semibold text-slate-800">
                        <span>
                          {h.from_status ? `${h.from_status} → ` : ""}
                          {h.to_status}
                        </span>
                        <span className="text-slate-400">
                          {formatTimestamp(h.changed_at)}
                        </span>
                      </div>
                      {h.note && (
                        <p className="text-slate-600 mt-0.5">{h.note}</p>
                      )}
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        By {h.changed_by}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
              Select a scheduled call from the table to view details, dial the
              customer, and update call status.
            </div>
          )}
        </div>
      </div>

      {/* Mark Sick / Leave Modal */}
      {showLeaveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-3">
            <h3 className="text-base font-bold text-slate-900">
              Mark Sick / On Leave ({poc.name})
            </h3>
            <p className="text-xs text-slate-500">
              Your upcoming uncompleted bookings during this leave will
              automatically reassign to available colleagues (or Unassigned if
              none are free).
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  const today = new Intl.DateTimeFormat("en-CA", {
                    timeZone: "Asia/Kolkata",
                  }).format(new Date());
                  setLeaveStart(today);
                  setLeaveEnd(today);
                  setLeaveKind("full");
                  setLeaveReason("Sick Leave");
                }}
                className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800"
              >
                Preset: Sick Today
              </button>
            </div>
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
                onClick={() => setShowLeaveModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await fetch(`/api/pocs/${poc.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "mark_leave",
                      startDate: leaveStart,
                      endDate: leaveEnd,
                      kind: leaveKind,
                      reason: leaveReason,
                      actor: poc.name,
                    }),
                  });
                  const data = await res.json();
                  setShowLeaveModal(false);
                  if (res.ok) {
                    setToast(
                      `Leave saved. Reassigned ${data.reassigned?.length || 0} bookings (${data.unassigned?.length || 0} unassigned for Admin).`
                    );
                    loadBookings(poc.id);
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
    </div>
  );
}
