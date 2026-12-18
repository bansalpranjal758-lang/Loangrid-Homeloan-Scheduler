"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Lock,
  LogOut,
  Phone,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  type DocRequirementConfig,
  MAX_DOC_FILE_SIZE_BYTES,
  formatFileSize,
} from "@/lib/doc-config";
import type {
  CustomerDocumentRecord,
  DocCollectionStatus,
  DocumentItemStatus,
} from "@/lib/types";

interface SafeDocFile extends Omit<CustomerDocumentRecord, "stored_path"> {}

interface DocSlotSummary {
  docType: string;
  label: string;
  mandatory: boolean;
  allowMultiple: boolean;
  status: DocumentItemStatus;
  files: SafeDocFile[];
  latestFile: SafeDocFile | null;
}

interface DocProgressSummary {
  mandatoryTotal: number;
  mandatoryUploaded: number;
  pendingCount: number;
  totalSlots: number;
  uploadedSlots: number;
  rejectedCount: number;
  underReviewCount: number;
  otherDocumentsCount: number;
  progressPercent: number;
  allMandatoryUploaded: boolean;
  lastUploadedAt: string | null;
  overallStatus: "Completed" | "Partial" | "Pending";
}

interface PortalStateResponse {
  ok: boolean;
  code?: string;
  message?: string;
  verified?: boolean;
  linkStatus?: DocCollectionStatus;
  customer?: {
    name: string;
    requiredLoanAmount: string | null;
    loanRequirement: string | null;
    expiresAt: string;
  };
  requiredDocs?: DocRequirementConfig[];
  slots?: Record<string, DocSlotSummary>;
  progress?: DocProgressSummary;
}

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

function statusPillClass(status: DocumentItemStatus): string {
  switch (status) {
    case "Uploaded":
      return "bg-emerald-100 text-emerald-800";
    case "Under Review":
      return "bg-indigo-100 text-indigo-800";
    case "Rejected":
      return "bg-rose-100 text-rose-800";
    case "Pending":
      return "bg-amber-100 text-amber-800";
  }
}

export function CustomerDocumentUploadPortal({ token }: { token: string }) {
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<PortalStateResponse | null>(null);

  // Step 1: Mobile OTP verification
  const [mobile, setMobile] = useState("");
  const [otpStep, setOtpStep] = useState<"mobile" | "otp">("mobile");
  const [otp, setOtp] = useState("");
  const [demoOtpNotice, setDemoOtpNotice] = useState<string | null>(null);
  const [maskedHint, setMaskedHint] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Step 2: Upload state
  const [uploadingType, setUploadingType] = useState<string | null>(null);
  const [uploadBanner, setUploadBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadPortal = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/document-upload/${token}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as PortalStateResponse;
      setState(data);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError(null);
    setDemoOtpNotice(null);
    setVerifying(true);
    try {
      const res = await fetch(`/api/document-upload/${token}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_otp", mobile }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVerifyError(data.message || "Could not verify mobile number.");
        return;
      }
      setOtpStep("otp");
      setMaskedHint(data.maskedMobile || null);
      if (data.demoOtp) {
        setDemoOtpNotice(data.demoOtp);
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError(null);
    setVerifying(true);
    try {
      const res = await fetch(`/api/document-upload/${token}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify_otp", mobile, otp }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVerifyError(data.message || "Invalid OTP.");
        return;
      }
      await loadPortal();
    } finally {
      setVerifying(false);
    }
  };

  const handleFileUpload = async (docType: string, file: File | undefined) => {
    if (!file) return;
    setUploadBanner(null);

    if (file.size > MAX_DOC_FILE_SIZE_BYTES) {
      setUploadBanner({
        type: "error",
        text: "File is larger than 10 MB. Please upload a smaller PDF, JPG, or PNG file.",
      });
      return;
    }

    setUploadingType(docType);
    try {
      const fd = new FormData();
      fd.append("docType", docType);
      fd.append("file", file);

      const res = await fetch(`/api/document-upload/${token}/upload`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "UNVERIFIED") {
          await loadPortal();
          return;
        }
        setUploadBanner({
          type: "error",
          text: data.message || "Upload failed. Please try again.",
        });
        return;
      }

      setState((prev) =>
        prev
          ? {
              ...prev,
              slots: data.slots || prev.slots,
              progress: data.progress || prev.progress,
            }
          : prev
      );
      setUploadBanner({
        type: "success",
        text: `${data.document?.doc_label || "Document"} uploaded successfully (${data.document?.original_filename}).`,
      });
    } finally {
      setUploadingType(null);
    }
  };

  const handleRemoveOtherDoc = async (fileId: string) => {
    setUploadBanner(null);
    const res = await fetch(
      `/api/document-upload/${token}/upload?fileId=${encodeURIComponent(fileId)}`,
      { method: "DELETE" }
    );
    const data = await res.json();
    if (res.ok) {
      setState((prev) =>
        prev
          ? {
              ...prev,
              slots: data.slots || prev.slots,
              progress: data.progress || prev.progress,
            }
          : prev
      );
      setUploadBanner({
        type: "success",
        text: "Supporting document removed.",
      });
    }
  };

  const handleSignOut = async () => {
    await fetch(`/api/document-upload/${token}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    });
    setOtpStep("mobile");
    setOtp("");
    setDemoOtpNotice(null);
    await loadPortal();
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center text-sm text-slate-500">
        Verifying your secure document upload link...
      </div>
    );
  }

  if (!state || !state.ok) {
    return (
      <div className="mx-auto max-w-md px-4 py-12">
        <div className="rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm space-y-3">
          <AlertTriangle className="h-10 w-10 text-rose-500 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">
            Invalid Upload Link
          </h1>
          <p className="text-xs text-slate-600">
            {state?.message ||
              "We could not find a document collection request matching this link."}
          </p>
          <Link
            href="/"
            className="inline-block rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            Back to LoanGrid
          </Link>
        </div>
      </div>
    );
  }

  if (state.linkStatus && state.linkStatus !== "Active") {
    return (
      <div className="mx-auto max-w-md px-4 py-12">
        <div className="rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm space-y-3">
          <Clock className="h-10 w-10 text-amber-500 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">
            Upload Link {state.linkStatus}
          </h1>
          <p className="text-xs text-slate-600">{state.message}</p>
          <Link
            href="/"
            className="inline-block rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            Schedule a Consultation Call
          </Link>
        </div>
      </div>
    );
  }

  // STEP 1: MOBILE NUMBER VERIFICATION
  if (!state.verified) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-200">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-bold text-slate-900">
              Verify Your Mobile Number
            </h1>
            <p className="text-xs text-slate-500">
              Enter the mobile number registered with LoanGrid to unlock your loan document checklist.
            </p>
          </div>

          {otpStep === "mobile" ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Registered Mobile Number *
                </label>
                <div className="relative">
                  <Phone className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="tel"
                    required
                    placeholder="Enter 10-digit mobile number"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-sm font-mono focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              {verifyError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {verifyError}
                </div>
              )}

              <button
                type="submit"
                disabled={verifying}
                className="w-full rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {verifying ? "Checking..." : "Send Verification OTP"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600 flex items-center justify-between">
                <span>
                  Verifying <strong className="font-mono">{maskedHint || mobile}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOtpStep("mobile");
                    setOtp("");
                    setDemoOtpNotice(null);
                    setVerifyError(null);
                  }}
                  className="font-semibold text-teal-700 hover:underline"
                >
                  Change
                </button>
              </div>

              {demoOtpNotice && (
                <div className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-900">
                  Simulated SMS OTP for testing:{" "}
                  <strong className="font-mono text-sm tracking-wider">
                    {demoOtpNotice}
                  </strong>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Enter 6-Digit OTP *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  placeholder="6-digit OTP"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-center font-mono text-lg tracking-[0.3em] focus:border-teal-600 focus:outline-none"
                />
              </div>

              {verifyError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {verifyError}
                </div>
              )}

              <button
                type="submit"
                disabled={verifying || otp.length < 6}
                className="w-full rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {verifying ? "Verifying..." : "Verify & Continue"}
              </button>

              <button
                type="button"
                onClick={handleRequestOtp}
                disabled={verifying}
                className="w-full text-center text-xs font-semibold text-teal-700 hover:underline"
              >
                Resend OTP
              </button>
            </form>
          )}

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 pt-1">
            <Lock className="h-3 w-3" />
            <span>Your documents are encrypted and visible only to LoanGrid.</span>
          </div>
        </div>
      </div>
    );
  }

  // STEP 2 & 3: DOCUMENT UPLOAD SCREEN
  const customer = state.customer!;
  const requiredDocs = state.requiredDocs || [];
  const slots = state.slots || {};
  const progress = state.progress!;

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 space-y-5">
      {/* Customer Header Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-teal-700">
              Loan Application Documents
            </span>
            <h1 className="text-xl font-bold text-slate-900 mt-0.5">
              Welcome, {customer.name}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              {customer.requiredLoanAmount && (
                <span>
                  Required Loan Amount:{" "}
                  <strong className="text-slate-900">
                    {customer.requiredLoanAmount}
                  </strong>
                </span>
              )}
              {customer.loanRequirement && (
                <span className="text-slate-500">
                  {customer.loanRequirement}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
          >
            <LogOut className="h-3 w-3" />
            Lock Session
          </button>
        </div>

        {/* Progress Indicator */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900">
              {progress.uploadedSlots} of {progress.totalSlots} document sections uploaded
              <span className="ml-1.5 font-normal text-slate-500">
                ({progress.mandatoryUploaded}/{progress.mandatoryTotal} mandatory)
              </span>
            </span>
            <span className="font-bold tabular-nums text-teal-800">
              {progress.progressPercent}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                progress.allMandatoryUploaded
                  ? "bg-emerald-600"
                  : "bg-teal-600"
              }`}
              style={{ width: `${progress.progressPercent}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              Allowed formats: PDF, JPG, JPEG, PNG (max 10 MB per file). You can leave and return using this link anytime.
            </span>
          </div>
        </div>

        {progress.allMandatoryUploaded && (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">
                All mandatory documents uploaded successfully!
              </div>
              <p className="text-emerald-800 mt-0.5">
                Our loan team has received your files and will review them shortly. You can still replace a document or add supporting files below if needed.
              </p>
            </div>
          </div>
        )}
      </div>

      {uploadBanner && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-medium ${
            uploadBanner.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <span>{uploadBanner.text}</span>
          <button
            type="button"
            onClick={() => setUploadBanner(null)}
            className="ml-2 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Document Checklist Cards */}
      <div className="space-y-3">
        {requiredDocs.map((def) => {
          const slot = slots[def.key];
          const files = slot?.files || [];
          const latest = slot?.latestFile || null;
          const isUploading = uploadingType === def.key;
          const status: DocumentItemStatus = slot?.status || "Pending";

          return (
            <div
              key={def.key}
              className={`rounded-2xl border bg-white p-4 shadow-sm space-y-3 transition ${
                status === "Rejected"
                  ? "border-rose-300"
                  : status === "Uploaded" || status === "Under Review"
                    ? "border-emerald-200"
                    : "border-slate-200"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900">
                    {def.label}
                  </h2>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      def.mandatory
                        ? "bg-slate-100 text-slate-700"
                        : "bg-slate-50 text-slate-500 border border-slate-200"
                    }`}
                  >
                    {def.mandatory ? "Mandatory" : "Optional"}
                  </span>
                </div>

                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusPillClass(
                    status
                  )}`}
                >
                  {status === "Pending" && !def.mandatory
                    ? files.length > 0
                      ? `${files.length} Uploaded`
                      : "Optional"
                    : status}
                </span>
              </div>

              {status === "Rejected" && latest?.rejection_reason && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <strong>Re-upload requested:</strong>{" "}
                    {latest.rejection_reason}
                  </div>
                </div>
              )}

              {/* Uploaded file list */}
              {files.length > 0 && (
                <div className="space-y-2">
                  {files.map((file) => (
                    <div
                      key={file.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="h-4 w-4 text-teal-700 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate max-w-[230px] sm:max-w-xs">
                            {file.original_filename}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {formatFileSize(file.file_size)} · Uploaded{" "}
                            {formatDateTime(file.uploaded_at)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <a
                          href={`/api/document-upload/${token}/files/${file.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Eye className="h-3 w-3" />
                          View
                        </a>
                        {def.allowMultiple && (
                          <button
                            type="button"
                            onClick={() => handleRemoveOtherDoc(file.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                            title="Remove file"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Upload / Re-upload Button */}
              <div className="flex items-center justify-between pt-1">
                <label
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                    isUploading
                      ? "bg-slate-200 text-slate-600 cursor-wait"
                      : files.length > 0 && !def.allowMultiple
                        ? "border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100"
                        : "bg-teal-700 text-white hover:bg-teal-800 shadow-sm"
                  }`}
                >
                  {isUploading ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Uploading...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {def.allowMultiple
                          ? files.length > 0
                            ? "Add More"
                            : "Upload"
                          : files.length > 0
                            ? "Replace"
                            : "Upload"}
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                    disabled={isUploading}
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      handleFileUpload(def.key, f);
                    }}
                  />
                </label>

                <span className="text-[11px] text-slate-400">
                  PDF, JPG, PNG
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
