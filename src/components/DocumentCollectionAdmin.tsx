"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  DEFAULT_DOCUMENT_TYPES,
  DEFAULT_QUICK_ADD_DOCS,
  type DocRequirementConfig,
  formatFileSize,
  makeCustomDocKey,
} from "@/lib/doc-config";
import type {
  BookingRecord,
  CustomerDocumentRecord,
  DocCollectionRequest,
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

interface DocMatrixRow {
  request: DocCollectionRequest;
  effectiveStatus: DocCollectionStatus;
  requiredDocs: DocRequirementConfig[];
  slots: Record<string, DocSlotSummary>;
  progress: DocProgressSummary;
  linkedBookingCode: string | null;
}

interface ExistingCustomerOption {
  mobile: string;
  name: string;
  email: string | null;
  loanRequirement: string | null;
  suggestedLoanAmount: string | null;
  bookingId: string;
  bookingCode: string;
  activeRequestId: string | null;
  activeRequestToken: string | null;
}

interface RequestDetailsPayload {
  request: DocCollectionRequest;
  effectiveStatus: DocCollectionStatus;
  requiredDocs: DocRequirementConfig[];
  slots: Record<string, DocSlotSummary>;
  progress: DocProgressSummary;
  historyDocs: SafeDocFile[];
  linkedBooking: (BookingRecord & { poc_name: string | null }) | null;
  otpLogs: {
    id: string;
    mobile: string;
    expires_at: string;
    attempts: number;
    verified_at: string | null;
    created_at: string;
  }[];
}

export interface PrefillDocCustomer {
  name: string;
  mobile: string;
  email?: string | null;
  loanRequirement?: string | null;
  bookingId?: string | null;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

function docStatusBadge(status: DocumentItemStatus): string {
  switch (status) {
    case "Uploaded":
      return "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200";
    case "Under Review":
      return "bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200";
    case "Rejected":
      return "bg-rose-50 text-rose-800 ring-1 ring-rose-200";
    case "Pending":
      return "bg-amber-50 text-amber-800 ring-1 ring-amber-200";
  }
}

function overallBadge(status: "Completed" | "Partial" | "Pending"): string {
  switch (status) {
    case "Completed":
      return "bg-emerald-100 text-emerald-800";
    case "Partial":
      return "bg-sky-100 text-sky-800";
    case "Pending":
      return "bg-slate-100 text-slate-700";
  }
}

function linkStatusBadge(status: DocCollectionStatus): string {
  switch (status) {
    case "Active":
      return "bg-teal-50 text-teal-800 ring-1 ring-teal-200";
    case "Closed":
      return "bg-slate-100 text-slate-700 ring-1 ring-slate-200";
    case "Expired":
      return "bg-rose-50 text-rose-700 ring-1 ring-rose-200";
  }
}

function CustomerDocChecklistEditor({
  docs,
  onChange,
  defaultDocs,
  quickAddDocs,
  showQuickAdd = true,
  onConfigureQuickAdds,
  allowEmpty = false,
}: {
  docs: DocRequirementConfig[];
  onChange: (next: DocRequirementConfig[]) => void;
  defaultDocs: DocRequirementConfig[];
  quickAddDocs?: DocRequirementConfig[];
  showQuickAdd?: boolean;
  onConfigureQuickAdds?: () => void;
  allowEmpty?: boolean;
}) {
  const [customLabel, setCustomLabel] = useState("");
  const [customMandatory, setCustomMandatory] = useState(true);

  const activeKeys = new Set(docs.map((d) => d.key));
  const activeLabelsLower = new Set(docs.map((d) => d.label.toLowerCase()));

  const removedDefaults = showQuickAdd
    ? defaultDocs.filter((d) => !activeKeys.has(d.key))
    : [];
  const availableExtras = showQuickAdd
    ? (quickAddDocs || []).filter(
        (s) => !activeLabelsLower.has(s.label.toLowerCase())
      )
    : [];

  const handleAddCustom = () => {
    const label = customLabel.trim();
    if (!label) return;
    if (activeLabelsLower.has(label.toLowerCase())) {
      setCustomLabel("");
      return;
    }
    const key = makeCustomDocKey(
      label,
      docs.map((d) => d.key)
    );
    onChange([
      ...docs,
      {
        key,
        label,
        description: "",
        mandatory: customMandatory,
        allowMultiple: false,
      },
    ]);
    setCustomLabel("");
  };

  return (
    <div className="space-y-2.5 text-xs">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {docs.map((doc, idx) => (
          <div
            key={doc.key}
            className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-2.5 py-1.5"
          >
            <span className="font-medium text-slate-800 truncate">
              {doc.label}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const next = [...docs];
                  next[idx] = { ...doc, mandatory: !doc.mandatory };
                  onChange(next);
                }}
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  doc.mandatory
                    ? "bg-teal-100 text-teal-800"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {doc.mandatory ? "Mandatory" : "Optional"}
              </button>
              <button
                type="button"
                disabled={!allowEmpty && docs.length <= 1}
                onClick={() => onChange(docs.filter((_, i) => i !== idx))}
                title="Remove document"
                aria-label={`Remove ${doc.label}`}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Custom document input */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={customLabel}
          onChange={(e) => setCustomLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleAddCustom();
            }
          }}
          placeholder="Add custom document (e.g. Property Papers)..."
          className="flex-1 min-w-[180px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
        <button
          type="button"
          onClick={() => setCustomMandatory((m) => !m)}
          className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
            customMandatory
              ? "border-teal-200 bg-teal-50 text-teal-800"
              : "border-slate-200 bg-white text-slate-600"
          }`}
        >
          {customMandatory ? "Mandatory" : "Optional"}
        </button>
        <button
          type="button"
          onClick={handleAddCustom}
          disabled={!customLabel.trim()}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-900 disabled:opacity-40"
        >
          <Plus className="h-3 w-3" />
          Add
        </button>
      </div>

      {showQuickAdd &&
        (removedDefaults.length > 0 ||
          availableExtras.length > 0 ||
          onConfigureQuickAdds) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[10px] font-semibold text-slate-500">
              Quick add:
            </span>
            {removedDefaults.map((def) => (
              <button
                key={def.key}
                type="button"
                onClick={() => onChange([...docs, def])}
                className="inline-flex items-center gap-0.5 rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:border-teal-400 hover:text-teal-800"
              >
                <Plus className="h-2.5 w-2.5" />
                {def.label}
              </button>
            ))}
            {availableExtras.map((extra) => (
              <button
                key={extra.key || extra.label}
                type="button"
                onClick={() =>
                  onChange([
                    ...docs,
                    {
                      key: makeCustomDocKey(
                        extra.label,
                        docs.map((d) => d.key)
                      ),
                      label: extra.label,
                      description: extra.description,
                      mandatory: extra.mandatory,
                      allowMultiple: Boolean(extra.allowMultiple),
                    },
                  ])
                }
                className="inline-flex items-center gap-0.5 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-teal-400 hover:text-teal-800"
              >
                <Plus className="h-2.5 w-2.5" />
                {extra.label}
              </button>
            ))}
            {onConfigureQuickAdds && (
              <button
                type="button"
                onClick={onConfigureQuickAdds}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-teal-300 bg-teal-50/70 px-2 py-0.5 text-[10px] font-semibold text-teal-800 hover:bg-teal-100"
              >
                <Settings2 className="h-2.5 w-2.5" />
                Configure
              </button>
            )}
          </div>
        )}
    </div>
  );
}

export function DocumentCollectionAdmin({
  prefillCustomer,
  onClearPrefill,
}: {
  prefillCustomer?: PrefillDocCustomer | null;
  onClearPrefill?: () => void;
}) {
  const [rows, setRows] = useState<DocMatrixRow[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    completed: 0,
    partial: 0,
    pending: 0,
    activeLinks: 0,
  });
  const [existingCustomers, setExistingCustomers] = useState<
    ExistingCustomerOption[]
  >([]);
  const [defaultDocsConfig, setDefaultDocsConfig] = useState<
    DocRequirementConfig[]
  >(DEFAULT_DOCUMENT_TYPES);
  const [quickAddDocsConfig, setQuickAddDocsConfig] = useState<
    DocRequirementConfig[]
  >(DEFAULT_QUICK_ADD_DOCS);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create request modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createMode, setCreateMode] = useState<"existing" | "new">("existing");
  const [selectedExistingMobile, setSelectedExistingMobile] = useState("");
  const [existingCustomerSearch, setExistingCustomerSearch] = useState("");
  const [formData, setFormData] = useState({
    customerName: "",
    customerMobile: "",
    customerEmail: "",
    loanRequirement: "",
    requiredLoanAmount: "",
    monthlyIncome: "",
    employmentType: "Salaried",
    bookingId: "",
    expiresInDays: 14,
  });
  const [createDocsList, setCreateDocsList] = useState<DocRequirementConfig[]>(
    DEFAULT_DOCUMENT_TYPES
  );
  const [createError, setCreateError] = useState<string | null>(null);
  const [duplicateExistingReq, setDuplicateExistingReq] =
    useState<DocCollectionRequest | null>(null);
  const [submittingCreate, setSubmittingCreate] = useState(false);

  // Customer Profile Modal
  const [profileDetails, setProfileDetails] =
    useState<RequestDetailsPayload | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [editingChecklist, setEditingChecklist] = useState(false);
  const [editableProfileDocs, setEditableProfileDocs] = useState<
    DocRequirementConfig[]
  >([]);
  const [savingChecklist, setSavingChecklist] = useState(false);
  const [profileForm, setProfileForm] = useState({
    customerName: "",
    customerMobile: "",
    customerEmail: "",
    requiredLoanAmount: "",
    monthlyIncome: "",
    employmentType: "",
    loanRequirement: "",
  });

  // Preview & Review Modal
  const [previewFile, setPreviewFile] = useState<SafeDocFile | null>(null);
  const [reviewStatus, setReviewStatus] = useState<
    "Uploaded" | "Under Review" | "Rejected"
  >("Uploaded");
  const [rejectionReason, setRejectionReason] = useState("");
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [savingReview, setSavingReview] = useState(false);

  // Configurable default docs & quick adds modal
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [configTab, setConfigTab] = useState<"defaults" | "quickAdds">(
    "defaults"
  );
  const [editableDefaults, setEditableDefaults] = useState<
    DocRequirementConfig[]
  >(DEFAULT_DOCUMENT_TYPES);
  const [editableQuickAdds, setEditableQuickAdds] = useState<
    DocRequirementConfig[]
  >(DEFAULT_QUICK_ADD_DOCS);

  const loadMatrix = useCallback(async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (statusFilter !== "All") params.set("submissionStatus", statusFilter);

    const res = await fetch(`/api/doc-collections?${params.toString()}`);
    const data = await res.json();
    if (data.ok) {
      setRows(data.rows || []);
      setStats(
        data.stats || {
          total: 0,
          completed: 0,
          partial: 0,
          pending: 0,
          activeLinks: 0,
        }
      );
      setExistingCustomers(data.existingCustomers || []);
      if (data.defaultDocsConfig) {
        setDefaultDocsConfig(data.defaultDocsConfig);
      }
      if (data.quickAddDocsConfig) {
        setQuickAddDocsConfig(data.quickAddDocsConfig);
      }
    }
    setLoading(false);
  }, [search, statusFilter]);

  useEffect(() => {
    loadMatrix();
  }, [loadMatrix]);

  // Real-time refresh while Document Collection tab is open
  useEffect(() => {
    const timer = setInterval(() => {
      loadMatrix();
    }, 10000);
    return () => clearInterval(timer);
  }, [loadMatrix]);

  const buildUploadUrl = (token: string) => {
    if (typeof window === "undefined") return `/document-upload/${token}`;
    return `${window.location.origin}/document-upload/${token}`;
  };

  const handleCopyLink = async (token: string, keyId: string) => {
    const url = buildUploadUrl(token);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(keyId);
      setBanner(`Upload link copied: ${url}`);
      setTimeout(() => {
        setCopiedId((prev) => (prev === keyId ? null : prev));
      }, 2500);
    } catch {
      setBanner(`Share this link with the customer: ${url}`);
    }
  };

  const openProfile = useCallback(async (requestId: string) => {
    setLoadingProfile(true);
    setEditingProfile(false);
    setEditingChecklist(false);
    const res = await fetch(`/api/doc-collections/${requestId}`);
    const data = await res.json();
    if (data.ok) {
      setProfileDetails(data);
      setEditableProfileDocs(data.requiredDocs || []);
      setProfileForm({
        customerName: data.request.customer_name || "",
        customerMobile: data.request.customer_mobile || "",
        customerEmail: data.request.customer_email || "",
        requiredLoanAmount: data.request.required_loan_amount || "",
        monthlyIncome: data.request.monthly_income || "",
        employmentType: data.request.employment_type || "",
        loanRequirement: data.request.loan_requirement || "",
      });
    }
    setLoadingProfile(false);
  }, []);

  // Handle jump from Scheduled Calls modal
  useEffect(() => {
    if (!prefillCustomer || loading) return;
    const match = existingCustomers.find(
      (c) =>
        c.mobile.slice(-10) === prefillCustomer.mobile.slice(-10) &&
        c.activeRequestId
    );
    if (match?.activeRequestId) {
      openProfile(match.activeRequestId);
      onClearPrefill?.();
      return;
    }

    setCreateMode(
      existingCustomers.some(
        (c) => c.mobile.slice(-10) === prefillCustomer.mobile.slice(-10)
      )
        ? "existing"
        : "new"
    );
    setSelectedExistingMobile(prefillCustomer.mobile);
    setFormData({
      customerName: prefillCustomer.name || "",
      customerMobile: prefillCustomer.mobile || "",
      customerEmail: prefillCustomer.email || "",
      loanRequirement: prefillCustomer.loanRequirement || "",
      requiredLoanAmount: "",
      monthlyIncome: "",
      employmentType: "Salaried",
      bookingId: prefillCustomer.bookingId || "",
      expiresInDays: 14,
    });
    setCreateDocsList(defaultDocsConfig);
    setCreateError(null);
    setDuplicateExistingReq(null);
    setShowCreateModal(true);
    onClearPrefill?.();
  }, [prefillCustomer, loading, existingCustomers, defaultDocsConfig, openProfile, onClearPrefill]);

  const handleOpenCreateModal = () => {
    setCreateError(null);
    setDuplicateExistingReq(null);
    setExistingCustomerSearch("");
    setCreateDocsList(defaultDocsConfig);
    const firstAvailable = existingCustomers.find((c) => !c.activeRequestId) || existingCustomers[0];
    if (firstAvailable) {
      setCreateMode("existing");
      setSelectedExistingMobile(firstAvailable.mobile);
      setFormData({
        customerName: firstAvailable.name,
        customerMobile: firstAvailable.mobile,
        customerEmail: firstAvailable.email || "",
        loanRequirement: firstAvailable.loanRequirement || "",
        requiredLoanAmount: firstAvailable.suggestedLoanAmount || "",
        monthlyIncome: "",
        employmentType: "Salaried",
        bookingId: firstAvailable.bookingId,
        expiresInDays: 14,
      });
    } else {
      setCreateMode("new");
      setSelectedExistingMobile("");
      setFormData({
        customerName: "",
        customerMobile: "",
        customerEmail: "",
        loanRequirement: "",
        requiredLoanAmount: "",
        monthlyIncome: "",
        employmentType: "Salaried",
        bookingId: "",
        expiresInDays: 14,
      });
    }
    setShowCreateModal(true);
  };

  const handleSelectExistingCustomer = (mobile: string) => {
    setSelectedExistingMobile(mobile);
    setCreateError(null);
    setDuplicateExistingReq(null);
    const cust = existingCustomers.find((c) => c.mobile === mobile);
    if (cust) {
      setFormData((prev) => ({
        ...prev,
        customerName: cust.name,
        customerMobile: cust.mobile,
        customerEmail: cust.email || "",
        loanRequirement: cust.loanRequirement || "",
        requiredLoanAmount: cust.suggestedLoanAmount || prev.requiredLoanAmount,
        bookingId: cust.bookingId,
      }));
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setDuplicateExistingReq(null);
    setSubmittingCreate(true);

    try {
      const res = await fetch("/api/doc-collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          requiredDocs: createDocsList,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.message || "Could not create upload link.");
        if (data.existingRequest) {
          setDuplicateExistingReq(data.existingRequest);
        }
        return;
      }

      setShowCreateModal(false);
      setBanner(
        `Document upload link generated for ${data.request.customer_name}.`
      );
      await loadMatrix();
      await openProfile(data.request.id);
    } finally {
      setSubmittingCreate(false);
    }
  };

  const handleSaveProfileChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileDetails) return;
    const res = await fetch(
      `/api/doc-collections/${profileDetails.request.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profileForm),
      }
    );
    if (res.ok) {
      setEditingProfile(false);
      setBanner("Customer profile updated.");
      await Promise.all([
        openProfile(profileDetails.request.id),
        loadMatrix(),
      ]);
    }
  };

  const handleUpdateLinkState = async (
    requestId: string,
    payload: { status?: DocCollectionStatus; extendDays?: number },
    msg: string
  ) => {
    const res = await fetch(`/api/doc-collections/${requestId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setBanner(msg);
      await Promise.all([openProfile(requestId), loadMatrix()]);
    }
  };

  const openFilePreview = (file: SafeDocFile) => {
    setPreviewFile(file);
    setReviewStatus(file.status);
    setRejectionReason(file.rejection_reason || "");
    setReviewError(null);
  };

  const handleSaveReview = async () => {
    if (!previewFile) return;
    setReviewError(null);
    if (reviewStatus === "Rejected" && !rejectionReason.trim()) {
      setReviewError("Please enter a rejection reason for the customer.");
      return;
    }
    setSavingReview(true);
    try {
      const res = await fetch(
        `/api/doc-collections/${previewFile.request_id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "review_document",
            fileId: previewFile.id,
            status: reviewStatus,
            rejectionReason:
              reviewStatus === "Rejected" ? rejectionReason.trim() : null,
            reviewedBy: "Admin",
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setReviewError(data.message || "Could not update document status.");
        return;
      }
      setPreviewFile(data.document);
      setBanner(
        `${previewFile.doc_label} marked as ${reviewStatus}.`
      );
      await loadMatrix();
      if (profileDetails?.request.id === previewFile.request_id) {
        await openProfile(previewFile.request_id);
      }
    } finally {
      setSavingReview(false);
    }
  };

  const openConfigModal = (tab: "defaults" | "quickAdds" = "defaults") => {
    setEditableDefaults(defaultDocsConfig);
    setEditableQuickAdds(quickAddDocsConfig);
    setConfigTab(tab);
    setShowConfigModal(true);
  };

  const handleSaveDefaultDocsConfig = async () => {
    const res = await fetch("/api/doc-collections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_default_docs",
        requiredDocs: editableDefaults,
        quickAddDocs: editableQuickAdds,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      if (data.defaultDocsConfig) setDefaultDocsConfig(data.defaultDocsConfig);
      if (data.quickAddDocsConfig)
        setQuickAddDocsConfig(data.quickAddDocsConfig);
      setShowConfigModal(false);
      setBanner("Document checklist defaults and Quick Add options saved.");
      loadMatrix();
    }
  };

  const handleSaveProfileChecklist = async () => {
    if (!profileDetails || editableProfileDocs.length === 0) return;
    setSavingChecklist(true);
    try {
      const res = await fetch(
        `/api/doc-collections/${profileDetails.request.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requiredDocs: editableProfileDocs }),
        }
      );
      if (res.ok) {
        setEditingChecklist(false);
        setBanner("Customer document requirements updated.");
        await Promise.all([
          openProfile(profileDetails.request.id),
          loadMatrix(),
        ]);
      }
    } finally {
      setSavingChecklist(false);
    }
  };

  const matrixColumns = defaultDocsConfig;
  const standardDocKeys = new Set(matrixColumns.map((c) => c.key));
  const hasCustomDocsInMatrix = rows.some((r) =>
    r.requiredDocs.some((d) => !standardDocKeys.has(d.key))
  );
  const tableColSpan =
    5 + matrixColumns.length + (hasCustomDocsInMatrix ? 1 : 0);

  return (
    <div className="space-y-5">
      {/* Header & Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Customer Document Collection
          </h2>
          <p className="text-xs text-slate-500">
            Generate unique OTP-verified upload links, track customer submission progress, and inspect uploaded KYC &amp; income files.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openConfigModal("defaults")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Doc Requirements
          </button>
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            Generate Upload Link
          </button>
        </div>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="text-[11px] font-medium text-slate-500">
            Total Customers
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums text-slate-900">
            {stats.total}
          </div>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 shadow-sm">
          <div className="text-[11px] font-medium text-emerald-700">
            Completed
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums text-emerald-900">
            {stats.completed}
          </div>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-3.5 shadow-sm">
          <div className="text-[11px] font-medium text-sky-700">
            Partially Submitted
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums text-sky-900">
            {stats.partial}
          </div>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3.5 shadow-sm">
          <div className="text-[11px] font-medium text-amber-800">
            Pending Upload
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums text-amber-950">
            {stats.pending}
          </div>
        </div>
        <div className="rounded-2xl border border-teal-200 bg-teal-50/50 p-3.5 shadow-sm">
          <div className="text-[11px] font-medium text-teal-800">
            Active Links
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums text-teal-950">
            {stats.activeLinks}
          </div>
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900">
          <span className="truncate">{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="ml-3 font-bold text-teal-700"
          >
            ✕
          </button>
        </div>
      )}

      {/* Matrix Filters + Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="border-b border-slate-200 p-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="absolute left-3 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search customer name, mobile, email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="rounded-xl border border-slate-300 pl-8 pr-3 py-1.5 text-xs w-64"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="All">All Submission Statuses</option>
              <option value="Completed">Completed</option>
              <option value="Partial">Partially Submitted</option>
              <option value="Pending">Pending</option>
              <option value="Expired">Expired Links</option>
              <option value="Closed">Closed Links</option>
            </select>
            {(search || statusFilter !== "All") && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("All");
                }}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Clear
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={loadMatrix}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync Progress
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="p-3 whitespace-nowrap">Customer Name</th>
                <th className="p-3 whitespace-nowrap">Mobile Number</th>
                <th className="p-3 whitespace-nowrap">Required Loan Amount</th>
                {matrixColumns.map((col) => (
                  <th key={col.key} className="p-3 whitespace-nowrap">
                    {col.label}
                  </th>
                ))}
                {hasCustomDocsInMatrix && (
                  <th className="p-3 whitespace-nowrap">Custom Docs</th>
                )}
                <th className="p-3 whitespace-nowrap">Submission Progress</th>
                <th className="p-3 whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td
                    colSpan={tableColSpan}
                    className="p-8 text-center text-slate-500"
                  >
                    Loading document collection matrix...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={tableColSpan}
                    className="p-10 text-center space-y-3"
                  >
                    <FolderOpen className="h-8 w-8 mx-auto text-slate-300" />
                    <div className="text-sm font-semibold text-slate-700">
                      No document collection requests yet
                    </div>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Initiate a document collection request for any existing customer or enter customer details to generate their unique upload link.
                    </p>
                    <button
                      type="button"
                      onClick={handleOpenCreateModal}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Generate Upload Link
                    </button>
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.request.id} className="hover:bg-slate-50/80">
                    <td className="p-3 align-top">
                      <button
                        type="button"
                        onClick={() => openProfile(row.request.id)}
                        className="text-left font-semibold text-teal-700 underline decoration-teal-300 underline-offset-2 hover:text-teal-900 hover:decoration-teal-700"
                      >
                        {row.request.customer_name}
                      </button>
                      {row.effectiveStatus !== "Active" && (
                        <div className="mt-1">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${linkStatusBadge(
                              row.effectiveStatus
                            )}`}
                          >
                            {row.effectiveStatus} Link
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="p-3 align-top font-mono text-slate-700 whitespace-nowrap">
                      {row.request.customer_mobile}
                    </td>

                    <td className="p-3 align-top text-slate-700 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">
                        {row.request.required_loan_amount || "—"}
                      </div>
                    </td>

                    {matrixColumns.map((col) => {
                      const slot = row.slots[col.key];
                      if (!slot) {
                        return (
                          <td
                            key={col.key}
                            className="p-3 align-top text-[11px] text-slate-400"
                          >
                            Not Required
                          </td>
                        );
                      }

                      if (slot.allowMultiple) {
                        return (
                          <td key={col.key} className="p-3 align-top">
                            {slot.files.length === 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                None (Optional)
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${docStatusBadge(
                                    slot.status
                                  )}`}
                                >
                                  {slot.files.length} file
                                  {slot.files.length > 1 ? "s" : ""}
                                </span>
                                {slot.latestFile && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openProfile(row.request.id)
                                    }
                                    title="View uploaded files"
                                    aria-label="View uploaded files"
                                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-teal-700 hover:bg-teal-50 hover:text-teal-900"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      }

                      return (
                        <td key={col.key} className="p-3 align-top">
                          {slot.latestFile ? (
                            <div className="space-y-1">
                              <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${docStatusBadge(
                                    slot.status
                                  )}`}
                                >
                                  {slot.status}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openFilePreview(slot.latestFile!)
                                  }
                                  title={`View ${col.label}`}
                                  aria-label={`View ${col.label}`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-teal-700 hover:bg-teal-50 hover:text-teal-900"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              {slot.status === "Rejected" &&
                                slot.latestFile.rejection_reason && (
                                  <div
                                    title={slot.latestFile.rejection_reason}
                                    className="max-w-[140px] truncate text-[10px] text-rose-700"
                                  >
                                    {slot.latestFile.rejection_reason}
                                  </div>
                                )}
                            </div>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${docStatusBadge(
                                "Pending"
                              )}`}
                            >
                              Pending
                            </span>
                          )}
                        </td>
                      );
                    })}

                    {hasCustomDocsInMatrix && (
                      <td className="p-3 align-top">
                        {(() => {
                          const customSlots = row.requiredDocs
                            .filter((d) => !standardDocKeys.has(d.key))
                            .map((d) => row.slots[d.key])
                            .filter(Boolean);
                          if (customSlots.length === 0) {
                            return (
                              <span className="text-[11px] text-slate-400">
                                —
                              </span>
                            );
                          }
                          return (
                            <div className="space-y-1">
                              {customSlots.map((slot) => (
                                <div
                                  key={slot.docType}
                                  className="inline-flex items-center gap-1 whitespace-nowrap mr-1.5"
                                >
                                  <span
                                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${docStatusBadge(
                                      slot.status
                                    )}`}
                                  >
                                    {slot.label}: {slot.status}
                                  </span>
                                  {slot.latestFile && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openFilePreview(slot.latestFile!)
                                      }
                                      title={`View ${slot.label}`}
                                      aria-label={`View ${slot.label}`}
                                      className="inline-flex h-5 w-5 items-center justify-center rounded text-teal-700 hover:bg-teal-50"
                                    >
                                      <Eye className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                      </td>
                    )}

                    <td
                      className="p-3 align-top min-w-[120px]"
                      title={
                        row.progress.lastUploadedAt
                          ? `Last upload: ${formatDateTime(row.progress.lastUploadedAt)}`
                          : undefined
                      }
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold tabular-nums text-slate-900">
                          {row.progress.mandatoryUploaded}/
                          {row.progress.mandatoryTotal}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${overallBadge(
                            row.progress.overallStatus
                          )}`}
                        >
                          {row.progress.progressPercent}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            row.progress.allMandatoryUploaded
                              ? "bg-emerald-600"
                              : "bg-teal-600"
                          }`}
                          style={{
                            width: `${row.progress.progressPercent}%`,
                          }}
                        />
                      </div>
                    </td>

                    <td className="p-3 align-top whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyLink(
                            row.request.token,
                            `row-${row.request.id}`
                          )
                        }
                        className="inline-flex items-center justify-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                      >
                        {copiedId === `row-${row.request.id}` ? (
                          <>
                            <Check className="h-3 w-3" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy Link
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CREATE DOCUMENT COLLECTION REQUEST MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleCreateRequest}
            className="w-full max-w-4xl rounded-2xl bg-white p-5 shadow-xl space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Initiate Customer Document Collection
                </h3>
                <p className="text-xs text-slate-500">
                  Select or enter customer details and tailor required documents for this customer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-6 space-y-3">

            {existingCustomers.length > 0 && (
              <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setCreateMode("existing");
                    if (selectedExistingMobile) {
                      handleSelectExistingCustomer(selectedExistingMobile);
                    } else if (existingCustomers[0]) {
                      handleSelectExistingCustomer(existingCustomers[0].mobile);
                    }
                  }}
                  className={`flex-1 rounded-lg py-1.5 ${
                    createMode === "existing"
                      ? "bg-white text-teal-800 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  Existing Customer ({existingCustomers.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreateMode("new");
                    setCreateError(null);
                    setDuplicateExistingReq(null);
                    setFormData({
                      customerName: "",
                      customerMobile: "",
                      customerEmail: "",
                      loanRequirement: "",
                      requiredLoanAmount: "",
                      monthlyIncome: "",
                      employmentType: "Salaried",
                      bookingId: "",
                      expiresInDays: 14,
                    });
                  }}
                  className={`flex-1 rounded-lg py-1.5 ${
                    createMode === "new"
                      ? "bg-white text-teal-800 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  New Customer Entry
                </button>
              </div>
            )}

            {createMode === "existing" && existingCustomers.length > 0 && (
              <div className="text-xs space-y-2">
                <label className="block font-semibold text-slate-700">
                  Select Customer from Scheduled Calls
                </label>
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={existingCustomerSearch}
                    onChange={(e) => setExistingCustomerSearch(e.target.value)}
                    placeholder="Search by customer name, mobile, or LG-XXXX..."
                    className="w-full rounded-xl border border-slate-300 pl-8 pr-8 py-2 text-xs focus:border-teal-600 focus:outline-none"
                  />
                  {existingCustomerSearch && (
                    <button
                      type="button"
                      onClick={() => setExistingCustomerSearch("")}
                      className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600"
                      aria-label="Clear customer search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {(() => {
                  const q = existingCustomerSearch.trim().toLowerCase();
                  const filtered = q
                    ? existingCustomers.filter(
                        (c) =>
                          c.name.toLowerCase().includes(q) ||
                          c.mobile.toLowerCase().includes(q) ||
                          c.bookingCode.toLowerCase().includes(q)
                      )
                    : existingCustomers;

                  return (
                    <div className="max-h-28 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
                      {filtered.length === 0 ? (
                        <div className="px-3 py-3 text-center text-[11px] text-slate-500">
                          No matching customers found.
                        </div>
                      ) : (
                        filtered.map((c) => {
                          const isSelected = c.mobile === selectedExistingMobile;
                          return (
                            <button
                              key={c.mobile}
                              type="button"
                              onClick={() =>
                                handleSelectExistingCustomer(c.mobile)
                              }
                              className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                                isSelected
                                  ? "bg-teal-50 text-teal-950"
                                  : "hover:bg-slate-50 text-slate-800"
                              }`}
                            >
                              <div className="min-w-0 truncate">
                                <span className="font-semibold">{c.name}</span>{" "}
                                <span className="font-mono text-slate-500">
                                  ({c.mobile})
                                </span>{" "}
                                <span className="text-slate-400">
                                  · {c.bookingCode}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {c.activeRequestId && (
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                    Active Link
                                  </span>
                                )}
                                {isSelected && (
                                  <Check className="h-3.5 w-3.5 text-teal-700" />
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  );
                })()}
                {(() => {
                  const chosen = existingCustomers.find(
                    (c) => c.mobile === selectedExistingMobile
                  );
                  if (chosen?.activeRequestId && chosen?.activeRequestToken) {
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <span>
                          An active link already exists for{" "}
                          <strong>{chosen.name}</strong>.
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyLink(
                                chosen.activeRequestToken!,
                                `dup-${chosen.activeRequestId}`
                              )
                            }
                            className="rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700"
                          >
                            Copy Existing Link
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowCreateModal(false);
                              openProfile(chosen.activeRequestId!);
                            }}
                            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900"
                          >
                            Open Profile
                          </button>
                        </div>
                      </div>
                    );
                  }
                  return null;
                })()}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  value={formData.customerName}
                  onChange={(e) =>
                    setFormData({ ...formData, customerName: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Registered Mobile Number *
                </label>
                <input
                  type="tel"
                  required
                  placeholder="10-digit mobile for OTP verification"
                  value={formData.customerMobile}
                  onChange={(e) =>
                    setFormData({ ...formData, customerMobile: e.target.value })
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
                  value={formData.customerEmail}
                  onChange={(e) =>
                    setFormData({ ...formData, customerEmail: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Required Loan Amount
                </label>
                <input
                  type="text"
                  placeholder="e.g. ₹75 Lakhs"
                  value={formData.requiredLoanAmount}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      requiredLoanAmount: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Monthly Salary / Income
                </label>
                <input
                  type="text"
                  placeholder="e.g. ₹1,45,000 / month"
                  value={formData.monthlyIncome}
                  onChange={(e) =>
                    setFormData({ ...formData, monthlyIncome: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Employment Type
                </label>
                <select
                  value={formData.employmentType}
                  onChange={(e) =>
                    setFormData({ ...formData, employmentType: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="Salaried">Salaried</option>
                  <option value="Self-Employed Professional">
                    Self-Employed Professional
                  </option>
                  <option value="Business Owner">Business Owner</option>
                  <option value="NRI">NRI</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">
                  Loan Requirement Notes
                </label>
                <input
                  type="text"
                  placeholder="e.g. New Home Loan · Bengaluru"
                  value={formData.loanRequirement}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      loanRequirement: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
            </div>

              {/* Required Docs selection (per customer) */}
              <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">
                    Required Documents for This Customer ({createDocsList.length})
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Expires in {formData.expiresInDays}d
                  </span>
                </div>
                <CustomerDocChecklistEditor
                  docs={createDocsList}
                  onChange={setCreateDocsList}
                  defaultDocs={defaultDocsConfig}
                  quickAddDocs={quickAddDocsConfig}
                  onConfigureQuickAdds={() => openConfigModal("quickAdds")}
                />
                <div className="flex items-center gap-2 text-xs pt-2 border-t border-slate-200">
                  <label className="text-slate-600 font-medium">
                    Link Expiry:
                  </label>
                  <select
                    value={formData.expiresInDays}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        expiresInDays: Number(e.target.value),
                      })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value={7}>7 days</option>
                    <option value={14}>14 days</option>
                    <option value={30}>30 days</option>
                  </select>
                </div>
              </div>
            </div>

            {createError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
                {duplicateExistingReq && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyLink(
                          duplicateExistingReq.token,
                          `err-${duplicateExistingReq.id}`
                        )
                      }
                      className="rounded-lg bg-rose-700 px-3 py-1 font-semibold text-white"
                    >
                      Copy Existing Link
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateModal(false);
                        openProfile(duplicateExistingReq.id);
                      }}
                      className="rounded-lg border border-rose-300 bg-white px-3 py-1 font-semibold text-rose-800"
                    >
                      View Customer Profile
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingCreate}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {submittingCreate ? "Generating..." : "Create Upload Link"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CUSTOMER PROFILE & DOCUMENT DETAILS MODAL */}
      {(profileDetails || loadingProfile) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-5 shadow-xl space-y-4 max-h-[92vh] overflow-y-auto">
            {loadingProfile || !profileDetails ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Loading customer document profile...
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900">
                        {profileDetails.request.customer_name}
                      </h3>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${linkStatusBadge(
                          profileDetails.effectiveStatus
                        )}`}
                      >
                        {profileDetails.effectiveStatus} Request
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Mobile: <span className="font-mono font-semibold text-slate-700">{profileDetails.request.customer_mobile}</span>
                      {profileDetails.request.customer_email
                        ? ` · Email: ${profileDetails.request.customer_email}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditableProfileDocs(profileDetails.requiredDocs);
                        setEditingChecklist((v) => !v);
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        editingChecklist
                          ? "bg-teal-700 text-white"
                          : "border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100"
                      }`}
                    >
                      {editingChecklist ? "Done Editing Docs" : "Customize Docs"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingProfile((v) => !v)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {editingProfile ? "Cancel Edit" : "Edit Profile"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileDetails(null)}
                      className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      Close
                    </button>
                  </div>
                </div>

                {editingChecklist && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3.5 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-teal-950">
                        Customize Required Documents for {profileDetails.request.customer_name}
                      </span>
                      <span className="text-[11px] text-teal-800">
                        Updates customer&apos;s upload link immediately
                      </span>
                    </div>
                    <CustomerDocChecklistEditor
                      docs={editableProfileDocs}
                      onChange={setEditableProfileDocs}
                      defaultDocs={defaultDocsConfig}
                      quickAddDocs={quickAddDocsConfig}
                      onConfigureQuickAdds={() => openConfigModal("quickAdds")}
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingChecklist(false)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={
                          savingChecklist || editableProfileDocs.length === 0
                        }
                        onClick={handleSaveProfileChecklist}
                        className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        {savingChecklist ? "Saving..." : "Save Requirements"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Share Document Link Bar */}
                <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-teal-950">
                      <Link2 className="h-4 w-4 text-teal-700" />
                      <span>Unique Customer Document Upload Link</span>
                    </div>
                    <span className="text-[11px] text-teal-800">
                      Expires {formatDateTime(profileDetails.request.expires_at)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={buildUploadUrl(profileDetails.request.token)}
                      className="flex-1 min-w-[220px] rounded-lg border border-teal-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyLink(
                          profileDetails.request.token,
                          `profile-${profileDetails.request.id}`
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 shadow-sm"
                    >
                      {copiedId === `profile-${profileDetails.request.id}` ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Link Copied!
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy Upload Link
                        </>
                      )}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateLinkState(
                          profileDetails.request.id,
                          { extendDays: 7 },
                          "Extended upload link validity by 7 days."
                        )
                      }
                      className="rounded-lg border border-teal-300 bg-white px-2.5 py-1 font-semibold text-teal-800 hover:bg-teal-50"
                    >
                      Extend +7 Days
                    </button>
                    {profileDetails.effectiveStatus === "Active" ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateLinkState(
                            profileDetails.request.id,
                            { status: "Closed" },
                            "Collection request closed."
                          )
                        }
                        className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        Close Request
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateLinkState(
                            profileDetails.request.id,
                            { status: "Active", extendDays: 7 },
                            "Collection request reopened for 7 days."
                          )
                        }
                        className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-50"
                      >
                        Reopen Request (+7 Days)
                      </button>
                    )}
                  </div>
                </div>

                {/* Customer Info or Inline Edit */}
                {editingProfile ? (
                  <form
                    onSubmit={handleSaveProfileChanges}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
                  >
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">
                        Customer Name
                      </label>
                      <input
                        type="text"
                        required
                        value={profileForm.customerName}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            customerName: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">
                        Mobile Number
                      </label>
                      <input
                        type="tel"
                        required
                        value={profileForm.customerMobile}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            customerMobile: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        value={profileForm.customerEmail}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            customerEmail: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">
                        Required Loan Amount
                      </label>
                      <input
                        type="text"
                        value={profileForm.requiredLoanAmount}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            requiredLoanAmount: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">
                        Monthly Salary / Income
                      </label>
                      <input
                        type="text"
                        value={profileForm.monthlyIncome}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            monthlyIncome: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">
                        Employment Type
                      </label>
                      <select
                        value={profileForm.employmentType}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            employmentType: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="">Not Specified</option>
                        <option value="Salaried">Salaried</option>
                        <option value="Self-Employed Professional">
                          Self-Employed Professional
                        </option>
                        <option value="Business Owner">Business Owner</option>
                        <option value="NRI">NRI</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3 flex items-end justify-between gap-3">
                      <div className="flex-1">
                        <label className="block font-medium text-slate-600 mb-1">
                          Loan Requirement Notes
                        </label>
                        <input
                          type="text"
                          value={profileForm.loanRequirement}
                          onChange={(e) =>
                            setProfileForm({
                              ...profileForm,
                              loanRequirement: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                      </div>
                      <button
                        type="submit"
                        className="rounded-lg bg-teal-700 px-4 py-1.5 font-semibold text-white hover:bg-teal-800"
                      >
                        Save Profile
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                    <div>
                      <div className="text-[11px] text-slate-500">
                        Required Loan Amount
                      </div>
                      <div className="font-semibold text-slate-900 mt-0.5">
                        {profileDetails.request.required_loan_amount || "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">
                        Monthly Salary / Income
                      </div>
                      <div className="font-semibold text-slate-900 mt-0.5">
                        {profileDetails.request.monthly_income || "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">
                        Employment Type
                      </div>
                      <div className="font-semibold text-slate-900 mt-0.5">
                        {profileDetails.request.employment_type || "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">
                        Submission Progress
                      </div>
                      <div className="font-semibold text-teal-800 mt-0.5">
                        {profileDetails.progress.mandatoryUploaded} of{" "}
                        {profileDetails.progress.mandatoryTotal} mandatory (
                        {profileDetails.progress.progressPercent}%)
                      </div>
                    </div>
                    {profileDetails.request.loan_requirement && (
                      <div className="col-span-2 sm:col-span-4 border-t border-slate-200 pt-2">
                        <span className="text-slate-500">
                          Loan Requirement:
                        </span>{" "}
                        <span className="font-medium text-slate-900">
                          {profileDetails.request.loan_requirement}
                        </span>
                        {profileDetails.linkedBooking?.poc_name && (
                          <span className="ml-2 text-slate-500">
                            · Assigned POC:{" "}
                            <strong className="text-slate-800">
                              {profileDetails.linkedBooking.poc_name}
                            </strong>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Document Status Section */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      Document Status ({profileDetails.progress.mandatoryUploaded}/
                      {profileDetails.progress.mandatoryTotal} Mandatory Uploaded ·{" "}
                      {profileDetails.progress.pendingCount} Pending)
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setEditableProfileDocs(profileDetails.requiredDocs);
                        setEditingChecklist((v) => !v);
                      }}
                      className="rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                    >
                      {editingChecklist ? "Close Checklist" : "+ Customize Docs"}
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {profileDetails.requiredDocs.map((def) => {
                      const slot = profileDetails.slots[def.key];
                      const files = slot?.files || [];
                      const slotStatus = slot?.status || "Pending";

                      return (
                        <div key={def.key} className="px-3.5 py-2.5 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="text-xs font-bold text-slate-900">
                                {def.label}
                              </span>
                              {!def.mandatory && (
                                <span className="text-[10px] font-medium text-slate-400">
                                  Optional
                                </span>
                              )}
                              {!def.allowMultiple && files[0] && (
                                <span className="text-[11px] text-slate-500 truncate max-w-[260px]">
                                  · {files[0].original_filename} ·{" "}
                                  {formatDateTime(files[0].uploaded_at)}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${docStatusBadge(
                                  slotStatus
                                )}`}
                              >
                                {slotStatus}
                              </span>
                              {!def.allowMultiple && files[0] && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openFilePreview(files[0])}
                                    title="View / Review"
                                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-teal-700 px-2.5 text-[11px] font-semibold text-white hover:bg-teal-800"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                    View
                                  </button>
                                  <a
                                    href={`/api/doc-collections/files/${files[0].id}?download=1`}
                                    title="Download"
                                    aria-label={`Download ${def.label}`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                  </a>
                                </>
                              )}
                            </div>
                          </div>

                          {!def.allowMultiple &&
                            files[0]?.status === "Rejected" &&
                            files[0].rejection_reason && (
                              <div className="text-[11px] font-medium text-rose-700">
                                Rejection reason: {files[0].rejection_reason}
                              </div>
                            )}

                          {def.allowMultiple && files.length > 0 && (
                            <div className="space-y-1 pt-0.5">
                              {files.map((file) => (
                                <div
                                  key={file.id}
                                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px]"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <FileText className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                                    <span className="font-medium text-slate-800 truncate max-w-[220px]">
                                      {file.original_filename}
                                    </span>
                                    <span className="text-[10px] text-slate-500">
                                      {formatDateTime(file.uploaded_at)}
                                    </span>
                                    {file.status === "Rejected" && (
                                      <span className="text-[10px] font-medium text-rose-700">
                                        · Rejected
                                        {file.rejection_reason
                                          ? `: ${file.rejection_reason}`
                                          : ""}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => openFilePreview(file)}
                                      className="inline-flex h-6 items-center gap-1 rounded bg-teal-700 px-2 text-[10px] font-semibold text-white hover:bg-teal-800"
                                    >
                                      <Eye className="h-3 w-3" />
                                      View
                                    </button>
                                    <a
                                      href={`/api/doc-collections/files/${file.id}?download=1`}
                                      title="Download"
                                      aria-label={`Download ${file.original_filename}`}
                                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                                    >
                                      <Download className="h-3 w-3" />
                                    </a>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* DOCUMENT PREVIEW & REVIEW MODAL */}
      {previewFile && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-4xl rounded-2xl bg-white p-5 shadow-2xl space-y-4 max-h-[94vh] flex flex-col">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    {previewFile.doc_label}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${docStatusBadge(
                      previewFile.status
                    )}`}
                  >
                    {previewFile.status}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {previewFile.original_filename} ·{" "}
                  {formatFileSize(previewFile.file_size)} · Uploaded{" "}
                  {formatDateTime(previewFile.uploaded_at)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`/api/doc-collections/files/${previewFile.id}?download=1`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewFile(null)}
                  className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                >
                  Close
                </button>
              </div>
            </div>

            {/* File Content Viewer */}
            <div className="flex-1 min-h-[340px] rounded-xl border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center">
              {previewFile.mime_type === "application/pdf" ? (
                <iframe
                  title={previewFile.original_filename}
                  src={`/api/doc-collections/files/${previewFile.id}`}
                  className="w-full h-[52vh] bg-white"
                />
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={`/api/doc-collections/files/${previewFile.id}`}
                  alt={previewFile.original_filename}
                  className="max-h-[52vh] max-w-full object-contain"
                />
              )}
            </div>

            {/* Admin Document Review Controls */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-slate-800">
                  <ShieldCheck className="h-4 w-4 text-teal-700" />
                  Document Verification Status
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(["Uploaded", "Under Review", "Rejected"] as const).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setReviewStatus(st)}
                        className={`rounded-lg px-3 py-1 font-semibold border transition ${
                          reviewStatus === st
                            ? st === "Rejected"
                              ? "border-rose-600 bg-rose-600 text-white"
                              : st === "Under Review"
                                ? "border-indigo-600 bg-indigo-600 text-white"
                                : "border-emerald-700 bg-emerald-700 text-white"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {st === "Uploaded" ? "Accept / Uploaded" : st}
                      </button>
                    )
                  )}
                </div>
              </div>

              {reviewStatus === "Rejected" && (
                <div>
                  <label className="block font-medium text-rose-800 mb-1">
                    Rejection Reason (visible to customer) *
                  </label>
                  <input
                    type="text"
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="e.g. Blurry image, please re-upload clear copy"
                    className="w-full rounded-lg border border-rose-300 bg-white px-3 py-1.5"
                  />
                </div>
              )}

              {reviewError && (
                <p className="text-xs font-medium text-rose-700">
                  {reviewError}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingReview}
                  onClick={handleSaveReview}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-1.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {savingReview ? "Saving..." : "Save Review Status"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DEFAULT DOCUMENT REQUIREMENTS & QUICK ADDS CONFIG MODAL */}
      {showConfigModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Configure Document Requirements &amp; Quick Adds
                </h3>
                <p className="text-xs text-slate-500">
                  Manage default checklists and reusable Quick Add chips used across customer links.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setConfigTab("defaults")}
                className={`flex-1 rounded-lg py-1.5 ${
                  configTab === "defaults"
                    ? "bg-white text-teal-800 shadow-sm"
                    : "text-slate-600"
                }`}
              >
                Default Checklist ({editableDefaults.length})
              </button>
              <button
                type="button"
                onClick={() => setConfigTab("quickAdds")}
                className={`flex-1 rounded-lg py-1.5 ${
                  configTab === "quickAdds"
                    ? "bg-white text-teal-800 shadow-sm"
                    : "text-slate-600"
                }`}
              >
                Quick Add Options ({editableQuickAdds.length})
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 max-h-[58vh] overflow-y-auto space-y-2.5">
              {configTab === "defaults" ? (
                <CustomerDocChecklistEditor
                  docs={editableDefaults}
                  onChange={setEditableDefaults}
                  defaultDocs={DEFAULT_DOCUMENT_TYPES}
                  showQuickAdd={false}
                />
              ) : (
                <>
                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span>
                      These chips appear under &ldquo;Quick add:&rdquo; when customizing any customer&apos;s documents.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditableQuickAdds(DEFAULT_QUICK_ADD_DOCS)
                      }
                      className="font-semibold text-teal-700 hover:underline shrink-0 ml-2"
                    >
                      Reset Defaults
                    </button>
                  </div>
                  <CustomerDocChecklistEditor
                    docs={editableQuickAdds}
                    onChange={setEditableQuickAdds}
                    defaultDocs={DEFAULT_DOCUMENT_TYPES}
                    showQuickAdd={false}
                    allowEmpty
                  />
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={editableDefaults.length === 0}
                onClick={handleSaveDefaultDocsConfig}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                Save Configuration
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
