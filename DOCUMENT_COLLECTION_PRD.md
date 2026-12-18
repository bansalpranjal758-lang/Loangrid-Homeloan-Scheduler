# LoanGrid – Customer Document Collection (PRD)

**Date:** 14 December 2026  
**Scope:** Dedicated Document Collection workspace (`/document-collection`) and customer upload portal (`/document-upload/[token]`) within the existing LoanGrid project.

---

## 1. Overview

LoanGrid enables the internal loan team / Admin to collect KYC and income documents from home-loan customers through unique, mobile-verified upload links and track submission progress in one customer-wise matrix.

### Goals
- Generate a unique, secure upload link per customer without duplicating active requests.
- Require customer mobile verification via OTP before exposing any customer details or upload access.
- Let customers upload, view, and replace required documents at their own pace from mobile or desktop.
- Give Admin real-time visibility into pending, uploaded, under-review, and rejected documents, with instant inline preview and download.

---

## 2. User Roles & Routes

| Role | Responsibility | Route |
|---|---|---|
| **Admin / Team** | Initiate requests, copy links, track matrix progress, inspect & review documents | `/document-collection` (linked from top nav & `/admin` call details) |
| **Customer** | Verify registered mobile via OTP and upload/replace required documents | `/document-upload/[token]` |

---

## 3. Admin Flow (`/document-collection`)

### 3.1 Generate Upload Link
1. Admin clicks **Generate Upload Link** (or jumps directly from a booking in `/admin` via **Collect / View Customer Documents**).
2. Admin picks an **Existing Customer** (searchable by Name, Mobile, or Booking ID `LG-XXXX`) or switches to **New Customer Entry**.
3. Fields captured:
   - Customer Name *(mandatory)*
   - Registered Mobile Number *(mandatory, 10–15 digits)*
   - Email *(optional)*
   - Required Loan Amount *(optional)*
   - Monthly Salary / Income *(optional)*
   - Employment Type *(Salaried / Self-Employed Professional / Business Owner / NRI)*
   - Loan Requirement Notes *(optional)*
   - Link Expiry *(7, 14, or 30 days; default 14 days)*
   - Required Documents Checklist *(customizable per individual customer: include/exclude default documents, toggle Mandatory vs Optional, pick from configurable Quick Add chips, or add customer-specific custom documents; global defaults and Quick Add options configurable via **Doc Requirements** or **Configure**)*
4. **Duplicate Guard:** If an active, non-expired link already exists for that mobile number, creation is blocked (`409`) and Admin is prompted to copy or open the existing request instead.

### 3.2 Customer Document Matrix
Summary strip shows **Total Customers**, **Completed**, **Partially Submitted**, **Pending Upload**, and **Active Links**.

Filters: Search (customer name, mobile, email, loan amount) and Submission Status (`All`, `Completed`, `Partial`, `Pending`, `Expired`, `Closed`). Auto-refreshes every 10 seconds.

| Column | Content |
|---|---|
| **Customer Name** | Clickable hyperlink opening the Customer Profile modal (shows `Expired` / `Closed` pill only if inactive) |
| **Mobile Number** | Customer's registered mobile |
| **Required Loan Amount** | Requested loan amount |
| **Aadhaar Card** | `Pending`, `Not Required`, or status pill (`Uploaded` / `Under Review` / `Rejected`) + inline eye icon to preview |
| **PAN Card** | Same per-slot status + inline eye icon (`Not Required` if excluded for customer) |
| **Bank Statement** | Same per-slot status + inline eye icon (`Not Required` if excluded for customer) |
| **Salary Slip** | Same per-slot status + inline eye icon (`Not Required` if excluded for customer) |
| **Other Documents** | `None (Optional)`, `Not Required`, or `<N> file(s)` + inline eye icon opening Customer Profile |
| **Custom Docs** *(shown when any customer has custom requirements)* | Customer-specific extra documents (`<Name>: <Status>` + inline eye icon) |
| **Submission Progress** | Mandatory count (`X/Y`), percentage pill (`P%`), and progress bar |
| **Action** | One-click **Copy Link** button with copied feedback |

### 3.3 Customer Profile & Document Review
Clicking a customer name opens their Profile Modal:
- **Customer Details:** Name, Mobile, Email, Required Loan Amount, Monthly Salary / Income, Employment Type, Loan Requirement Notes (inline editable via **Edit Profile**).
- **Share Document Link:** Read-only link URL, expiry timestamp, **Copy Upload Link**, **Extend +7 Days**, and **Close Request** / **Reopen Request**.
- **Document Status List:** Clean single-row list per document showing name, uploaded filename + timestamp, status pill (`Uploaded`, `Under Review`, `Rejected`, `Pending`), **View**, and **Download**. Admin can click **Edit Requirements** to add, remove, or toggle Mandatory/Optional documents for that specific customer anytime without regenerating their link.
- **Document Preview & Review Modal:** Inline PDF (`<iframe>`) or image (`<img>`) viewer, file metadata, **Download**, and Admin review actions:
  - **Accept / Uploaded**
  - **Under Review**
  - **Reject** *(requires a rejection reason shown directly to the customer)*

---

## 4. Customer Flow (`/document-upload/[token]`)

### 4.1 Link State Handling
- **Invalid token:** Shows clear invalid-link error.
- **Expired / Closed link:** Shows link-status notice without exposing any customer data.

### 4.2 Step 1 — Mobile Number Verification
- Before verification, **zero customer information or document lists** are returned by `/api/document-upload/[token]`.
- Customer enters their 10-digit registered mobile number and clicks **Send Verification OTP**.
- Backend checks normalized last-10-digit mobile match against the request (`403` mismatch error if wrong).
- On match, generates a 6-digit OTP (5-minute expiry, max 5 failed attempts).
- Customer submits OTP; backend sets an HMAC-SHA256 signed `HttpOnly` cookie (`lg_doc_session`) scoped strictly to that `requestId`.

### 4.3 Step 2 — Document Upload & Progress
- Displays **Customer Name**, **Required Loan Amount**, overall progress bar (`X of Y document sections uploaded` + `%`), and a confirmation banner once all mandatory documents are uploaded.
- **Per-Customer Document Checklist** *(seeded from `doc_collection_settings` defaults and tailored per customer in `required_docs_json`)*:
  1. **Aadhaar Card** *(default Mandatory, single active file)*
  2. **PAN Card** *(default Mandatory, single active file)*
  3. **Bank Statement** *(default Mandatory, single active file)*
  4. **Salary Slip** *(default Mandatory, single active file)*
  5. **Other Documents** *(default Optional, supports multiple supporting files + delete)*
  6. **Customer-Specific Documents** *(optional/mandatory custom documents added by Admin per applicant, e.g. `ITR (Last 3 Years)`, `GST / Business Proof`, `Form 16`, `Property Papers`, `Co-Applicant KYC`, `Passport & Visa`)*
- **Actions per card:**
  - Pending primary doc: **Upload**
  - Uploaded primary doc: **View** link + **Replace** (keeps upload history via `version` & `is_current = 0`)
  - Rejected doc: displays **Re-upload requested: `<reason>`** alert
  - Multi-file `Other Documents`: **Upload** / **Add More**, **View**, and remove icon
- Customers can leave and return anytime via the same link until closed or expired.

---

## 5. Security, Storage & Validation Rules

| Area | Rule |
|---|---|
| **Token Security** | 192-bit URL-safe random token (`crypto.randomBytes(24).toString("base64url")`) |
| **Cross-Customer Isolation** | Signed `lg_doc_session` cookie is bound to `requestId`; customer file route rejects `file.request_id !== request.id` (`403`) |
| **File Validation (Server-Side)** | Allows `.pdf`, `.jpg`, `.jpeg`, `.png` up to **10 MB**; verifies extension, declared MIME, and file magic bytes (`%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47`) |
| **Private File Storage** | Stored outside `public/` under `data/uploads/<requestId>/<docId><ext>` with path-traversal protection |
| **Download Headers** | Served via API routes with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store` |

---

## 6. Edge Cases

| Scenario | Expected Behaviour |
|---|---|
| Wrong mobile entered on OTP screen | Reject with mismatch error; do not issue OTP or reveal customer details |
| Spoofed file extension (e.g. text renamed `.pdf`) or `> 10 MB` | Reject on server (`400`) with clear validation message |
| Customer re-uploads a document (or fixes a Rejected doc) | Marks old record `is_current = 0`, saves new file with `version + 1` and status `Uploaded` |
| Admin rejects without entering reason | Blocked until a rejection reason is provided |
| Duplicate link creation for same active customer mobile | Blocked (`409`); surfaces existing active link and profile |
| Customer opens expired or closed link | Blocks OTP/uploads (`410`) and shows link status message |
| Link extended or reopened by Admin | Restores `Active` status for uploads while preserving all previously uploaded files |

---

## 7. Acceptance Criteria

- [x] Dedicated `/document-collection` page accessible from navigation and linked from `/admin` call details.
- [x] Admin can search existing customers or enter new customer details and generate a unique upload link without duplicate active links.
- [x] Customer-wise Document Matrix shows live submission status, progress (`X/Y` & `%`), inline preview trigger (`<Eye />`), and one-click **Copy Link**.
- [x] Customer `/document-upload/[token]` blocks customer info until mobile OTP verification passes.
- [x] Customers can upload, view, replace, and add `Other Documents` (`PDF`, `JPG`, `JPEG`, `PNG` up to 10 MB) with progress synced to the Admin matrix.
- [x] Admin can preview PDFs/images inline, download files privately, and mark documents `Uploaded`, `Under Review`, or `Rejected` (with reason).
