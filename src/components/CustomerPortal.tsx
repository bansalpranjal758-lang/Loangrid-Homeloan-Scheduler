"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Clock,
  RefreshCw,
  XCircle,
} from "lucide-react";
import type { AvailableSlot, BookingRecord, SchedulingConfig } from "@/lib/types";

interface EnrichedBooking extends BookingRecord {
  poc_name?: string | null;
}

function formatDateHeading(dateStr: string): { top: string; bottom: string } {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0));
  return {
    top: new Intl.DateTimeFormat("en-IN", { weekday: "short" }).format(dt),
    bottom: new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
    }).format(dt),
  };
}

function formatFullDay(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0));
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "short",
  }).format(dt);
}

function format12h(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function CustomerPortal() {
  const [tab, setTab] = useState<"book" | "manage">("book");
  const [sessionKey] = useState(
    () => `sess-${Math.random().toString(36).slice(2, 10)}`
  );

  // Form fields (Section 3.1)
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [loanRequirement, setLoanRequirement] = useState("");

  // Slots
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [config, setConfig] = useState<SchedulingConfig | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedTime, setSelectedTime] = useState("");
  const [holdExpiresAt, setHoldExpiresAt] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    booking: EnrichedBooking;
    assignedPoc: { id: string; name: string } | null;
  } | null>(null);

  // Manage / Reschedule / Cancel state
  const [lookupQuery, setLookupQuery] = useState("");
  const [foundBookings, setFoundBookings] = useState<EnrichedBooking[]>([]);
  const [searching, setSearching] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] =
    useState<EnrichedBooking | null>(null);
  const [reschedDate, setReschedDate] = useState("");
  const [reschedTime, setReschedTime] = useState("");
  const [manageBanner, setManageBanner] = useState<string | null>(null);

  const fetchSlots = useCallback(async () => {
    setLoadingSlots(true);
    try {
      const res = await fetch(
        `/api/slots?sessionKey=${encodeURIComponent(sessionKey)}`
      );
      const data = await res.json();
      const list: AvailableSlot[] = data.slots || [];
      setSlots(list);
      if (data.config) setConfig(data.config);
      if (list.length > 0) {
        setSelectedDate((prev) =>
          list.some((s) => s.slotDate === prev) ? prev : list[0].slotDate
        );
      } else {
        setSelectedDate("");
      }
    } finally {
      setLoadingSlots(false);
    }
  }, [sessionKey]);

  useEffect(() => {
    fetchSlots();
  }, [fetchSlots]);

  const uniqueDates = useMemo(() => {
    const set = new Set<string>();
    for (const s of slots) set.add(s.slotDate);
    return Array.from(set);
  }, [slots]);

  const slotsForDate = useMemo(
    () => slots.filter((s) => s.slotDate === selectedDate),
    [slots, selectedDate]
  );

  const handleSelectSlot = async (slot: AvailableSlot) => {
    setSelectedDate(slot.slotDate);
    setSelectedTime(slot.slotTime);
    const res = await fetch("/api/slots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slotStartUtc: slot.slotStartUtc,
        sessionKey,
      }),
    });
    const data = await res.json();
    if (data.expiresAt) setHoldExpiresAt(data.expiresAt);
  };

  const handleBookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Name is mandatory.");
      return;
    }
    const digits = mobile.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 15) {
      setError("Please enter a valid mobile number (10–15 digits).");
      return;
    }
    if (!selectedDate || !selectedTime) {
      setError("Please select a preferred date and time slot.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/callbacks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: name,
          customerMobile: mobile,
          customerEmail: email || undefined,
          loanRequirement: loanRequirement || undefined,
          slotDate: selectedDate,
          slotTime: selectedTime,
          sessionKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Could not complete booking.");
        fetchSlots();
        return;
      }
      setConfirmed({ booking: data.booking, assignedPoc: data.assignedPoc });
      setLookupQuery(data.booking.booking_code);
      setHoldExpiresAt(null);
      fetchSlots();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSearchBookings = async (qOverride?: string) => {
    const q = (qOverride ?? lookupQuery).trim();
    if (!q) return;
    setSearching(true);
    try {
      const isCode = q.toUpperCase().startsWith("LG-");
      const param = isCode
        ? `bookingCode=${encodeURIComponent(q)}`
        : `mobile=${encodeURIComponent(q)}`;
      const res = await fetch(`/api/callbacks?${param}`);
      const data = await res.json();
      setFoundBookings(data.bookings || []);
    } finally {
      setSearching(false);
    }
  };

  const handleRescheduleConfirm = async () => {
    if (!rescheduleTarget || !reschedDate || !reschedTime) return;
    const res = await fetch(`/api/callbacks/${rescheduleTarget.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reschedule",
        slotDate: reschedDate,
        slotTime: reschedTime,
        sessionKey,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setManageBanner(data.message || "Selected slot is no longer available.");
      fetchSlots();
      return;
    }
    setManageBanner(
      `Booking ${data.booking.booking_code} rescheduled to ${formatFullDay(
        data.booking.slot_date
      )} at ${format12h(data.booking.slot_time)}.`
    );
    if (confirmed?.booking.id === data.booking.id) {
      setConfirmed({
        booking: data.booking,
        assignedPoc: data.assignedPoc
          ? { id: data.assignedPoc.id, name: data.assignedPoc.name }
          : confirmed?.assignedPoc || null,
      });
    }
    setRescheduleTarget(null);
    fetchSlots();
    if (lookupQuery) handleSearchBookings();
  };

  const handleCancelBooking = async (bk: EnrichedBooking) => {
    const res = await fetch(`/api/callbacks/${bk.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel" }),
    });
    if (res.ok) {
      setManageBanner(
        `Booking ${bk.booking_code} cancelled and slot capacity released.`
      );
      if (confirmed?.booking.id === bk.id) {
        setConfirmed(null);
      }
      fetchSlots();
      if (lookupQuery) handleSearchBookings();
    }
  };

  const openReschedule = (bk: EnrichedBooking) => {
    setRescheduleTarget(bk);
    const first = slots[0];
    setReschedDate(first?.slotDate || "");
    setReschedTime(first?.slotTime || "");
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-5">
      {/* Mode Switcher */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Consultation Call Scheduling
          </h1>
          <p className="text-xs text-slate-500">
            Book a {config?.slotDurationMin || 30}-minute slot over the next{" "}
            {config?.bookingWindowDays || 7} days, or reschedule/cancel an
            existing booking.
          </p>
        </div>
        <div className="flex rounded-xl bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => {
              setTab("book");
              setConfirmed(null);
            }}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === "book"
                ? "bg-white text-teal-800 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Schedule Call
          </button>
          <button
            type="button"
            onClick={() => setTab("manage")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === "manage"
                ? "bg-white text-teal-800 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Reschedule / Cancel
          </button>
        </div>
      </div>

      {manageBanner && (
        <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900">
          <span>{manageBanner}</span>
          <button
            type="button"
            onClick={() => setManageBanner(null)}
            className="font-bold text-teal-700"
          >
            ✕
          </button>
        </div>
      )}

      {tab === "book" ? (
        confirmed ? (
          /* Booking Confirmation (Section 3.3) */
          <div className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-emerald-100 p-2 text-emerald-700">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  Booking ID: {confirmed.booking.booking_code}
                </div>
                <h2 className="text-lg font-bold text-slate-900 mt-1">
                  Consultation Scheduled
                </h2>
                <p className="text-sm text-slate-700 mt-1">
                  Your consultation call has been scheduled for{" "}
                  <strong>{formatFullDay(confirmed.booking.slot_date)}</strong>{" "}
                  at{" "}
                  <strong>{format12h(confirmed.booking.slot_time)}</strong>. Our
                  loan consultant will contact you.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs grid sm:grid-cols-2 gap-3">
              <div>
                <div className="text-slate-500">Customer</div>
                <div className="font-semibold text-slate-900">
                  {confirmed.booking.customer_name} (
                  {confirmed.booking.customer_mobile})
                </div>
              </div>
              <div>
                <div className="text-slate-500">Assigned Loan Consultant</div>
                <div className="font-semibold text-teal-800">
                  {confirmed.assignedPoc?.name || "Assigned Consultant"}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => openReschedule(confirmed.booking)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Reschedule
              </button>
              <button
                type="button"
                onClick={() => handleCancelBooking(confirmed.booking)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <XCircle className="h-3.5 w-3.5" />
                Cancel Booking
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmed(null);
                  setName("");
                  setMobile("");
                  setEmail("");
                  setLoanRequirement("");
                  setSelectedTime("");
                }}
                className="ml-auto text-xs font-semibold text-teal-700 hover:underline"
              >
                Book Another Call →
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleBookSubmit}
            className="grid gap-6 lg:grid-cols-12"
          >
            {/* Left 5 Cols: Customer Fields */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
              <h2 className="text-sm font-bold text-slate-900">
                1. Your Contact Details
              </h2>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Rohan Sharma"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mobile Number <span className="text-rose-600">*</span>
                </label>
                <input
                  type="tel"
                  required
                  placeholder="10-digit mobile number"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email{" "}
                  <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  type="email"
                  placeholder="rohan@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Loan Amount / Requirement{" "}
                  <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. ₹65L Home Purchase in Bengaluru"
                  value={loanRequirement}
                  onChange={(e) => setLoanRequirement(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Right 7 Cols: Date & Available Time Slot Selection */}
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Calendar className="h-4 w-4 text-teal-700" />
                    2. Select Preferred Date & Time Slot *
                  </h2>
                  <span className="text-[11px] text-slate-500">IST</span>
                </div>

                {loadingSlots ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    Loading available dates and slots...
                  </div>
                ) : uniqueDates.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
                    No consultation slots are currently available. Please check
                    back later.
                  </div>
                ) : (
                  <>
                    {/* Date Strip */}
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {uniqueDates.map((d) => {
                        const lbl = formatDateHeading(d);
                        const isSel = selectedDate === d;
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              setSelectedDate(d);
                              setSelectedTime("");
                            }}
                            className={`shrink-0 rounded-xl border px-3.5 py-2 text-center transition ${
                              isSel
                                ? "border-teal-700 bg-teal-700 text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            <div className="text-[11px] opacity-80">
                              {lbl.top}
                            </div>
                            <div className="text-xs font-bold">
                              {lbl.bottom}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Available Slots Only (Sections 3.2 & 6) */}
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-60 overflow-y-auto pr-1">
                      {slotsForDate.map((slot) => {
                        const isSel =
                          selectedDate === slot.slotDate &&
                          selectedTime === slot.slotTime;
                        return (
                          <button
                            key={slot.slotStartUtc}
                            type="button"
                            onClick={() => handleSelectSlot(slot)}
                            className={`rounded-xl border px-2.5 py-2.5 text-center transition ${
                              isSel
                                ? "border-teal-700 bg-teal-700 text-white font-semibold shadow-sm"
                                : "border-slate-200 bg-white text-slate-800 hover:border-teal-500"
                            }`}
                          >
                            <div className="text-xs font-semibold tabular-nums">
                              {slot.displayTime}
                            </div>
                            <div
                              className={`text-[10px] mt-0.5 ${
                                isSel ? "text-teal-100" : "text-slate-400"
                              }`}
                            >
                              {slot.freeCapacity} open
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {holdExpiresAt && selectedTime && (
                      <div className="flex items-center gap-1.5 text-xs text-teal-700">
                        <Clock className="h-3.5 w-3.5" />
                        Slot temporarily reserved for 5 minutes while you
                        confirm.
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="space-y-3 pt-2">
                {error && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {error}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={submitting || uniqueDates.length === 0}
                  className="w-full rounded-xl bg-teal-700 py-3 text-sm font-bold text-white shadow-sm hover:bg-teal-800 disabled:opacity-60 transition"
                >
                  {submitting
                    ? "Scheduling & Assigning Consultant..."
                    : "Confirm Consultation Call"}
                </button>
              </div>
            </div>
          </form>
        )
      ) : (
        /* Reschedule / Cancel Tab */
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900 mb-1">
              Find Your Scheduled Call
            </h2>
            <p className="text-xs text-slate-500 mb-3">
              Enter your Booking ID (e.g.{" "}
              <code className="bg-slate-100 px-1 rounded">LG-1002</code>) or
              Mobile Number (e.g.{" "}
              <code className="bg-slate-100 px-1 rounded">9811233440</code>).
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={lookupQuery}
                onChange={(e) => setLookupQuery(e.target.value)}
                placeholder="Booking ID or Mobile Number"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => handleSearchBookings()}
                className="rounded-xl bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800"
              >
                Search
              </button>
            </div>
          </div>

          {searching ? (
            <div className="text-center py-6 text-xs text-slate-500">
              Searching bookings...
            </div>
          ) : foundBookings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
              Enter your Booking ID or Mobile Number above to reschedule or
              cancel.
            </div>
          ) : (
            <div className="space-y-3">
              {foundBookings.map((bk) => {
                const canModify = !["Cancelled", "Completed"].includes(
                  bk.status
                );
                return (
                  <div
                    key={bk.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-teal-700">
                          {bk.booking_code}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {bk.status}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-slate-900 mt-1">
                        {formatFullDay(bk.slot_date)} at{" "}
                        {format12h(bk.slot_time)}
                      </div>
                      <div className="text-xs text-slate-500">
                        Consultant: {bk.poc_name || "Assigned Consultant"}
                        {bk.loan_requirement ? ` · ${bk.loan_requirement}` : ""}
                      </div>
                    </div>

                    {canModify && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => openReschedule(bk)}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Reschedule
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCancelBooking(bk)}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Reschedule {rescheduleTarget.booking_code}
              </h3>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="text-xs font-semibold text-slate-500"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Pick a new available date and time slot. Existing consultant is
              retained if free; otherwise reassigned automatically.
            </p>
            <div className="grid grid-cols-3 gap-2 max-h-64 overflow-y-auto">
              {slots.slice(0, 24).map((slot) => {
                const isSel =
                  reschedDate === slot.slotDate &&
                  reschedTime === slot.slotTime;
                return (
                  <button
                    key={slot.slotStartUtc}
                    type="button"
                    onClick={() => {
                      setReschedDate(slot.slotDate);
                      setReschedTime(slot.slotTime);
                    }}
                    className={`rounded-lg border p-2 text-left transition ${
                      isSel
                        ? "border-teal-700 bg-teal-50 ring-1 ring-teal-700"
                        : "border-slate-200 hover:border-teal-500"
                    }`}
                  >
                    <div className="text-[10px] text-slate-500">
                      {formatDateHeading(slot.slotDate).bottom}
                    </div>
                    <div className="text-xs font-semibold text-slate-900">
                      {slot.displayTime}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!reschedDate || !reschedTime}
                onClick={handleRescheduleConfirm}
                className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                Confirm Reschedule
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
