import {
  pgTable,
  serial,
  varchar,
  text,
  date,
  timestamp,
  integer,
  boolean,
  doublePrecision,
  uniqueIndex,
  index,
  primaryKey,
  bigint,
  bigserial,
  jsonb,
} from "drizzle-orm/pg-core";

// =====================
// EMPLOYEES (master)
// =====================
export const employees = pgTable("employees", {
  id: serial("id").primaryKey(),
  employeeId: varchar("employee_id", { length: 20 }).notNull().unique(),

  // Personal
  firstName: varchar("first_name", { length: 80 }).notNull(),
  lastName: varchar("last_name", { length: 80 }).notNull(),
  fatherName: varchar("father_name", { length: 120 }),
  dob: date("dob"),
  gender: varchar("gender", { length: 12 }),
  maritalStatus: varchar("marital_status", { length: 12 }),
  nationality: varchar("nationality", { length: 60 }),
  religion: varchar("religion", { length: 40 }),
  bloodGroup: varchar("blood_group", { length: 6 }),

  // Identification
  cnic: varchar("cnic", { length: 20 }),
  cnicExpiry: date("cnic_expiry"),
  passportNumber: varchar("passport_number", { length: 30 }),
  passportExpiry: date("passport_expiry"),
  ssiNumber: varchar("ssi_number", { length: 40 }),
  ssiExpiry: date("ssi_expiry"),
  ubiNumber: varchar("ubi_number", { length: 40 }),
  ubiExpiry: date("ubi_expiry"),

  // Contact
  phone: varchar("phone", { length: 25 }),
  altPhone: varchar("alt_phone", { length: 25 }),
  email: varchar("email", { length: 120 }),
  currentAddress: text("current_address"),
  permanentAddress: text("permanent_address"),
  city: varchar("city", { length: 60 }),

  // Emergency
  emergencyName: varchar("emergency_name", { length: 120 }),
  emergencyRelation: varchar("emergency_relation", { length: 40 }),
  emergencyPhone: varchar("emergency_phone", { length: 25 }),

  // Job
  designation: varchar("designation", { length: 80 }),
  department: varchar("department", { length: 60 }),
  joiningDate: date("joining_date"),
  employmentType: varchar("employment_type", { length: 20 }),
  reportingManager: varchar("reporting_manager", { length: 120 }),
  workLocation: varchar("work_location", { length: 80 }),
  shift: varchar("shift", { length: 30 }),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  contractExpiry: date("contract_expiry"),
  resignationDate: date("resignation_date"),
  // Short numeric PIN the employee types at the Station terminal to punch
  // hourly (mid-day) leaves in/out. Unique among employees.
  stationPin: varchar("station_pin", { length: 6 }),
  // Manually-assigned KPI template code (a designation code from lib/kpi/catalog,
  // e.g. "FIN"). Null = employee is not KPI-tracked.
  kpiTemplate: varchar("kpi_template", { length: 10 }),

  // Compensation
  basicSalary: integer("basic_salary"),
  conveyance: integer("conveyance").default(0),
  houseRentPercent: integer("house_rent_percent").default(0),
  medicalPercent: integer("medical_percent").default(0),
  incomeTaxPercent: integer("income_tax_percent").default(0),
  incomeTaxAmount: integer("income_tax_amount").default(0),
  eobiEmployeePercent: integer("eobi_employee_percent").default(0),
  eobiEmployeeAmount: integer("eobi_employee_amount").default(0),
  eobiEmployerPercent: integer("eobi_employer_percent").default(0),
  eobiEmployerAmount: integer("eobi_employer_amount").default(1850),
  // Per-employee minimum wage (PKR). EOBI % is computed against this, not basic.
  minimumWage: integer("minimum_wage").default(37000),
  // Per-employee ESSI / Social Security employer contribution (PKR).
  essiContribution: integer("essi_contribution").default(2400),
  accommodation: integer("accommodation").default(0),
  food: integer("food").default(0),

  // Banking
  bankName: varchar("bank_name", { length: 80 }),
  accountTitle: varchar("account_title", { length: 120 }),
  accountNumber: varchar("account_number", { length: 40 }),
  iban: varchar("iban", { length: 40 }),

  // Document URLs
  photoUrl: text("photo_url"),
  cnicFrontUrl: text("cnic_front_url"),
  cnicBackUrl: text("cnic_back_url"),
  passportUrl: text("passport_url"),
  ssiUrl: text("ssi_url"),
  ubiUrl: text("ubi_url"),

  // Notes
  notes: text("notes"),

  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// =====================
// EDUCATION (one-to-many)
// =====================
export const educationRecords = pgTable("education_records", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  degree: varchar("degree", { length: 100 }).notNull(),
  institution: varchar("institution", { length: 160 }),
  yearCompleted: varchar("year_completed", { length: 10 }),
  grade: varchar("grade", { length: 30 }),
  certificateUrl: text("certificate_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// =====================
// ATTENDANCE
// =====================
export const attendance = pgTable("attendance", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("present"), // present | absent | leave | half-day | late
  checkIn: varchar("check_in", { length: 8 }),    // HH:MM
  checkOut: varchar("check_out", { length: 8 }),  // HH:MM
  // Hourly (mid-day) leave taken during the shift, in minutes.
  // Official leave is excused (no deduction); personal leave is deducted
  // from worked time exactly like lateness.
  officialLeaveMin: integer("official_leave_min").notNull().default(0),
  personalLeaveMin: integer("personal_leave_min").notNull().default(0),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// =====================
// ACTIVITY LOG (audit trail)
// =====================
// One row per meaningful write: who did what, optionally to which employee.
// employeeId is a plain integer (no FK) so history survives employee deletion;
// userName is snapshotted for the same reason.
export const activityLog = pgTable("activity_log", {
  id: serial("id").primaryKey(),
  userId: integer("user_id"),
  userName: varchar("user_name", { length: 120 }).notNull(),
  action: varchar("action", { length: 40 }).notNull(), // e.g. "attendance.mark"
  employeeId: integer("employee_id"),
  summary: text("summary").notNull(), // human-readable sentence
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// =====================
// STATION LEAVES (hourly in/out punches at the Station terminal)
// =====================
// One row per "trip" outside the factory. outAt is set when the employee
// punches out; inAt is filled when they punch back in (null = still out).
// minutes is the closed duration (round((inAt-outAt)/60s)); only "personal"
// minutes are deducted from worked hours — "official" is excused.
export const stationLeaves = pgTable("station_leaves", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  date: date("date").notNull(),                 // local day of the punch-out
  outAt: timestamp("out_at", { withTimezone: true }).notNull(),
  inAt: timestamp("in_at", { withTimezone: true }),
  type: varchar("type", { length: 12 }).notNull().default("personal"), // personal | official
  reason: varchar("reason", { length: 200 }),   // free-text, captured at punch-out
  minutes: integer("minutes"),                  // filled on punch-in
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Daily overtime hours per employee — recorded on the Overtime page, shown as a
// monthly grid. One row per (employee, date); `hours` is a decimal (e.g. 2.5).
export const overtime = pgTable("overtime", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  hours: doublePrecision("hours").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({ uq: uniqueIndex("overtime_emp_date_uq").on(t.employeeId, t.date) }));

// =====================
// PURCHASE REQUISITIONS (PR Register)
// =====================
// Mirrors the columns of the company's Excel "PR REGISTER" sheet.
export const purchaseRequisitions = pgTable("purchase_requisitions", {
  id: serial("id").primaryKey(),
  // Sequential requisition number. NOT unique: one PR can span several item
  // rows (e.g. PR 121 has 10 items in the legacy register), and a few legacy
  // rows have no number at all.
  prNo: integer("pr_no"),
  date: date("date"),                              // requisition date (missing on some legacy rows)
  department: varchar("department", { length: 60 }),
  concernedPerson: varchar("concerned_person", { length: 120 }),
  category: varchar("category", { length: 60 }),
  // Line items. Authoritative for new (multi-item) requisitions; stored as a
  // JSON string like inspections.results. The scalar itemName/quantity/uom/
  // value columns below are kept as a denormalised mirror (first item / total)
  // so legacy rows, filters and the old Excel export keep working.
  items: text("items").notNull().default("[]"),    // [{itemName,category,quantity,uom,value}]
  itemName: text("item_name"),
  quantity: doublePrecision("quantity"),
  uom: varchar("uom", { length: 20 }),             // unit of measure
  receivedByAdmin: boolean("received_by_admin").notNull().default(false), // material received (Admin marks)
  receivedDate: date("received_date"),             // when Admin marked it received
  value: integer("value"),                         // PKR — total across items
  requiredDate: date("required_date"),
  hodApproval: varchar("hod_approval", { length: 20 }), // Approved | Not Approved | null (pending)
  hrApproval: varchar("hr_approval", { length: 20 }),   // HR's own decision: Approved | Rejected | null (pending)
  status: varchar("status", { length: 30 }).notNull().default("PR Raised"), // PR Raised | Approved | Material Received | Closed
  poNo: varchar("po_no", { length: 40 }),
  remarks: text("remarks"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// =====================
// KPI VALUES (per employee, per month, raw operand inputs)
// =====================
// One row per operand HR types: (employee, year, month, kpiIdx, inputKey) -> value.
// kpiIdx/inputKey are relative to the employee's assigned template in
// lib/kpi/catalog. templateCode is stored so historical values stay aligned
// even if the employee's template assignment later changes.
export const kpiValues = pgTable("kpi_values", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  templateCode: varchar("template_code", { length: 10 }).notNull(),
  year: integer("year").notNull(),
  month: integer("month").notNull(),   // 1-12
  kpiIdx: integer("kpi_idx").notNull(),
  inputKey: varchar("input_key", { length: 40 }).notNull(),
  value: doublePrecision("value"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  uq: uniqueIndex("kpi_values_uq").on(t.employeeId, t.year, t.month, t.kpiIdx, t.inputKey),
}));

// Per-employee numeric target override for qualitative targets ("≥ Budget").
export const kpiTargets = pgTable("kpi_targets", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  year: integer("year").notNull(),
  kpiIdx: integer("kpi_idx").notNull(),
  target: doublePrecision("target"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  uq: uniqueIndex("kpi_targets_uq").on(t.employeeId, t.year, t.kpiIdx),
}));

// Tracks which dates have been "closed" by admin
export const attendanceDays = pgTable("attendance_days", {
  date: date("date").primaryKey(),
  closedAt: timestamp("closed_at").defaultNow().notNull(),
  closedBy: varchar("closed_by", { length: 80 }),
});

// =====================
// BIOMETRIC DEVICE (ZKTeco, fed by the bridge on the factory LAN)
// =====================
// Tables are created on first use by ensureDeviceTables() in lib/deviceServer.ts.

// One row per device: latest health from the bridge's heartbeat.
export const attendanceDevices = pgTable("attendance_devices", {
  serial: varchar("serial", { length: 40 }).primaryKey(),
  name: varchar("name", { length: 80 }),
  firmware: varchar("firmware", { length: 80 }),
  ip: varchar("ip", { length: 45 }),
  bridgeVersion: varchar("bridge_version", { length: 20 }),
  deviceTime: timestamp("device_time", { withTimezone: true }),
  clockDriftSeconds: integer("clock_drift_seconds"),
  counts: jsonb("counts"),
  invalidPunchCount: integer("invalid_punch_count"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  // How often the bridge syncs, so the app knows when a heartbeat is overdue.
  pollIntervalSeconds: integer("poll_interval_seconds"),
  // lastSeenAt is the bridge's last check-in; deviceReadAt the last time it
  // actually read the device. When it can't, deviceError says why, since
  // deviceErrorSince.
  deviceReadAt: timestamp("device_read_at", { withTimezone: true }),
  deviceError: text("device_error"),
  deviceErrorSince: timestamp("device_error_since", { withTimezone: true }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
});

// Users enrolled on a device. employeeId links a device user to an ERP
// employee; null until HR maps them. Refreshed by every heartbeat.
export const attendanceDeviceUsers = pgTable("attendance_device_users", {
  deviceSerial: varchar("device_serial", { length: 40 }).notNull(),
  deviceUserId: varchar("device_user_id", { length: 24 }).notNull(),
  name: varchar("name", { length: 80 }),
  card: bigint("card", { mode: "number" }),
  privilege: varchar("privilege", { length: 10 }),
  employeeId: integer("employee_id").references(() => employees.id, { onDelete: "set null" }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.deviceSerial, t.deviceUserId] }),
}));

// Raw punches exactly as the device recorded them. The unique index makes
// re-sent punches a no-op (the bridge deliberately overlaps and retries).
export const devicePunches = pgTable("device_punches", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  deviceSerial: varchar("device_serial", { length: 40 }).notNull(),
  deviceUserId: varchar("device_user_id", { length: 24 }).notNull(),
  punchedAt: timestamp("punched_at", { withTimezone: true }).notNull(),
  verifyMethod: varchar("verify_method", { length: 16 }),
  verifyCode: integer("verify_code"),
  punchState: integer("punch_state"),
  receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  uq: uniqueIndex("device_punches_uq").on(t.deviceSerial, t.deviceUserId, t.punchedAt),
  byTime: index("device_punches_punched_at_idx").on(t.punchedAt),
}));

// =====================
// LEAVE TYPES
// =====================
export const leaveTypes = pgTable("leave_types", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 60 }).notNull().unique(),
  daysAllowed: integer("days_allowed").notNull().default(0),
  isPaid: boolean("is_paid").notNull().default(true),
  color: varchar("color", { length: 16 }).default("#185FA5"),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// =====================
// SALARY RECORDS (generated slip snapshot)
// =====================
export const salaryRecords = pgTable("salary_records", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
  month: varchar("month", { length: 20 }).notNull(),
  monthNum: integer("month_num"),
  year: integer("year").notNull(),
  // Employee snapshot
  employeeCode: varchar("employee_code", { length: 20 }),
  employeeName: varchar("employee_name", { length: 160 }),
  designation: varchar("designation", { length: 80 }),
  department: varchar("department", { length: 60 }),
  // Structure snapshot
  basicSalary: integer("basic_salary").notNull().default(0),
  conveyance: integer("conveyance").notNull().default(0),
  houseRentPercent: integer("house_rent_percent").notNull().default(0),
  medicalPercent: integer("medical_percent").notNull().default(0),
  incomeTaxPercent: integer("income_tax_percent").notNull().default(0),
  incomeTaxAmount: integer("income_tax_amount").notNull().default(0),
  eobiEmployeePercent: integer("eobi_employee_percent").notNull().default(0),
  eobiEmployeeAmount: integer("eobi_employee_amount").notNull().default(0),
  eobiEmployerPercent: integer("eobi_employer_percent").notNull().default(0),
  eobiEmployerAmount: integer("eobi_employer_amount").notNull().default(0),
  // Snapshot of statutory minimum wage at the time of slip generation —
  // used to recompute EOBI when reading historical slips.
  minimumWage: integer("minimum_wage").notNull().default(37000),
  // Per-slip inputs
  overtime: integer("overtime").notNull().default(0),
  otherDeduction: integer("other_deduction").notNull().default(0),
  // Attendance
  daysPresent: integer("days_present").notNull().default(0),
  daysAbsent: integer("days_absent").notNull().default(0),
  daysLeave: integer("days_leave").notNull().default(0),
  weekOffs: integer("week_offs").notNull().default(0),
  // Computed amounts
  houseRent: integer("house_rent").notNull().default(0),
  medical: integer("medical").notNull().default(0),
  grossEarnings: integer("gross_earnings").notNull().default(0),
  incomeTax: integer("income_tax").notNull().default(0),
  eobiEmployee: integer("eobi_employee").notNull().default(0),
  eobiEmployer: integer("eobi_employer").notNull().default(0),
  absentDeduction: integer("absent_deduction").notNull().default(0),
  totalDeductions: integer("total_deductions").notNull().default(0),
  netPay: integer("net_pay").notNull().default(0),
  // Not-deducted benefits (informational on slip)
  accommodation: integer("accommodation").notNull().default(0),
  food: integer("food").notNull().default(0),
  essiContribution: integer("essi_contribution").notNull().default(0),
  eobiEmployerContribution: integer("eobi_employer_contribution").notNull().default(0),
  totalNotDeducted: integer("total_not_deducted").notNull().default(0),
  // Meta
  notes: text("notes"),
  generatedBy: varchar("generated_by", { length: 120 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// =====================
// LEAVE REQUESTS
// =====================
export const leaveRequests = pgTable("leave_requests", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  leaveTypeId: integer("leave_type_id")
    .notNull()
    .references(() => leaveTypes.id),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  days: integer("days").notNull(),
  halfSegment: varchar("half_segment", { length: 20 }), // 'first' | 'second' | null
  reason: text("reason"),
  dutiesAssignedTo: text("duties_assigned_to"),
  medicalCertAttached: varchar("medical_cert_attached", { length: 4 }), // yes | no | null
  status: varchar("status", { length: 20 }).notNull().default("pending"), // pending | approved | rejected
  decidedAt: timestamp("decided_at"),
  decidedBy: varchar("decided_by", { length: 80 }),
  decisionNote: text("decision_note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// =====================
// OTHER DOCUMENTS (one-to-many)
// =====================
export const otherDocuments = pgTable("other_documents", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  label: varchar("label", { length: 120 }).notNull(),
  url: text("url").notNull(),
  category: varchar("category", { length: 20 }), // 'leave-form' | 'half-day-form' | 'misc' | null
  formDate: date("form_date"),                    // when the form was filed (signed)
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// =====================
// EXPERIENCE (one-to-many)
// =====================
export const experienceRecords = pgTable("experience_records", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  company: varchar("company", { length: 160 }).notNull(),
  position: varchar("position", { length: 100 }),
  fromDate: date("from_date"),
  toDate: date("to_date"),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// =====================
// AUTH: USERS
// =====================
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: varchar("email", { length: 160 }).notNull().unique(),
  name: varchar("name", { length: 120 }).notNull(),
  role: varchar("role", { length: 20 }).notNull().default("hr"), // admin | hr | ceo
  passwordHash: text("password_hash"),
  active: boolean("active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// =====================
// AUTH: SESSIONS
// =====================
export const sessions = pgTable("sessions", {
  token: varchar("token", { length: 80 }).primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// =====================
// AUTH: SETUP / RESET TOKENS
// =====================
export const setupTokens = pgTable("setup_tokens", {
  token: varchar("token", { length: 80 }).primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  purpose: varchar("purpose", { length: 20 }).notNull(), // invite | reset
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// =====================
// AUTH: ROLE PERMISSIONS
// =====================
// One row per role. `modules` is a comma-separated list of module keys the
// role may open (see lib/permissions.ts). `canEdit=false` makes the role
// view-only across everything (like the CEO role). superadmin is always
// full-access and is never read from this table.
export const rolePermissions = pgTable("role_permissions", {
  role: varchar("role", { length: 20 }).primaryKey(),
  modules: text("modules").notNull().default(""),
  // Which of the granted modules the role may also EDIT (subset of `modules`).
  // NULL = legacy row → derive from `canEdit` (edit-all or view-all).
  editModules: text("edit_modules"),
  canEdit: boolean("can_edit").notNull().default(true),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Roles the owner creates from inside the app (beyond the built-in ones).
// `roleKey` is the slug stored on users.role and role_permissions.role.
export const customRoles = pgTable("custom_roles", {
  id: serial("id").primaryKey(),
  roleKey: varchar("role_key", { length: 20 }).notNull().unique(),
  label: varchar("label", { length: 80 }).notNull(),
  color: varchar("color", { length: 20 }).notNull().default("#64748B"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// =====================
// PROCUREMENT: Demand → PO → GRN
// Line items are stored as a JSON string in `items` (one row per form).
// =====================
export const demands = pgTable("demands", {
  id: serial("id").primaryKey(),
  demandNo: integer("demand_no").notNull(),          // auto running serial
  date: date("date").notNull(),
  requiredBy: date("required_by"),                   // "arrange by ___"
  demandBy: varchar("demand_by", { length: 160 }),
  department: varchar("department", { length: 120 }),
  preparedBy: varchar("prepared_by", { length: 120 }),
  approvedBy: varchar("approved_by", { length: 120 }),
  sectionIncharge: varchar("section_incharge", { length: 120 }),
  items: text("items").notNull().default("[]"),      // [{srNo,material,requiredFor,quantity,remarks}]
  status: varchar("status", { length: 20 }).notNull().default("open"), // open | ordered | closed | cancelled
  cancelledAt: date("cancelled_at"),                 // Demand tab → Cancel (only while no PO is made)
  cancelledBy: varchar("cancelled_by", { length: 120 }),
  cancelReason: text("cancel_reason"),
  createdByUserId: integer("created_by_user_id"),
  createdByName: varchar("created_by_name", { length: 120 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const purchaseOrders = pgTable("purchase_orders", {
  id: serial("id").primaryKey(),
  poNo: integer("po_no").notNull(),                  // auto running serial
  demandId: integer("demand_id"),                    // nullable — PO can be standalone
  demandNo: integer("demand_no"),                    // denormalised for display
  date: date("date").notNull(),
  demandByName: varchar("demand_by_name", { length: 160 }),
  supplierName: varchar("supplier_name", { length: 200 }),
  supplierBrand: varchar("supplier_brand", { length: 160 }),
  expectedDate: date("expected_date"),
  orderPlacedBy: varchar("order_placed_by", { length: 120 }),
  approvedBy: varchar("approved_by", { length: 120 }),
  remarks: text("remarks"),
  supplierAddress: text("supplier_address"),
  supplierContact: varchar("supplier_contact", { length: 160 }),
  supplierPhone: varchar("supplier_phone", { length: 60 }),
  supplierConcernedPerson: varchar("supplier_concerned_person", { length: 160 }),
  supplierNtn: varchar("supplier_ntn", { length: 40 }),
  supplierStrn: varchar("supplier_strn", { length: 40 }),
  specification: text("specification"),
  terms: text("terms"),
  discount: doublePrecision("discount").default(0),   // whole-PO discount in Rs (worked out from discount_text)
  discountText: varchar("discount_text", { length: 20 }), // as typed: "5000" or "5%"
  // Supplier tax status for THIS order. true = registered (has sales-tax
  // invoice), false = unregistered, null = not yet marked.
  registered: boolean("registered"),
  // Retired: the manual reference rate that used to be typed into the PO
  // register list. Rates are entered per line item inside the PO itself now,
  // and nothing reads these. Mapped only so the schema still matches the
  // real table — the columns are left in place rather than dropped so the
  // handful of rates already typed in aren't destroyed.
  rate: doublePrecision("rate"),
  rateUom: varchar("rate_uom", { length: 20 }),
  rateTaxPct: doublePrecision("rate_tax_pct"),
  items: text("items").notNull().default("[]"),      // [{srNo,item,specifications,quality,quantity}]
  status: varchar("status", { length: 20 }).notNull().default("open"), // open | received | closed
  // The goods physically in (PO tab → Mark received), apart from the GRR, which follows. Only a PO marked
  // received is offered on a new GRR. Null = still pending.
  receivedAt: date("received_at"),
  receivedBy: varchar("received_by", { length: 120 }),
  receivedMarkedAt: timestamp("received_marked_at"),
  // PO tab → Cancel (status 'cancelled'; only while no GRR is made and the goods aren't marked received).
  cancelledAt: date("cancelled_at"),
  cancelledBy: varchar("cancelled_by", { length: 120 }),
  cancelReason: text("cancel_reason"),
  createdByUserId: integer("created_by_user_id"),
  createdByName: varchar("created_by_name", { length: 120 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const inspections = pgTable("inspections", {
  id: serial("id").primaryKey(),
  inspNo: integer("insp_no").notNull(),              // auto running serial
  poId: integer("po_id"),                            // nullable — can be standalone
  poNo: integer("po_no"),                            // denormalised for display
  date: date("date").notNull(),
  materialType: varchar("material_type", { length: 160 }),
  supplierName: varchar("supplier_name", { length: 200 }),
  results: text("results").notNull().default("[]"),  // [{parameter,standard,samples[4]}]
  inspectedBy: varchar("inspected_by", { length: 120 }),
  createdByUserId: integer("created_by_user_id"),
  createdByName: varchar("created_by_name", { length: 120 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Reusable supplier directory for the PO form — pick one to auto-fill name /
// address / contact, or type freely without saving.
export const suppliers = pgTable("suppliers", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 200 }).notNull(),
  brand: varchar("brand", { length: 160 }),
  address: text("address"),
  contact: varchar("contact", { length: 160 }),
  concernedPerson: varchar("concerned_person", { length: 160 }),
  ntn: varchar("ntn", { length: 40 }),
  strn: varchar("strn", { length: 40 }),
  // true = registered (sales-tax invoice), false = unregistered, null = unmarked.
  registered: boolean("registered"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Reference rate / tax % noted by hand against a product + supplier in the
// Supplier Directory. Purely a note to look at: the directory falls back to
// the rate on that product's latest PO when there's no row here, and nothing
// stored here is ever written back to a purchase order. Keyed on the same
// free-text product description + supplier name the By-product view groups on.
export const supplierProductRates = pgTable("supplier_product_rates", {
  id: serial("id").primaryKey(),
  product: text("product").notNull(),
  supplier: text("supplier").notNull(),
  rate: doublePrecision("rate"),
  taxPct: doublePrecision("tax_pct"),
  uom: varchar("uom", { length: 30 }),     // the unit the noted rate is per (ton, ream…); blank = the PO's
  updatedBy: varchar("updated_by", { length: 120 }),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const grns = pgTable("grns", {
  id: serial("id").primaryKey(),
  grnNo: integer("grn_no").notNull(),                // auto running serial (internal doc no)
  gatePassNo: varchar("gate_pass_no", { length: 60 }), // inward gate pass — entered by hand
  invNo: varchar("inv_no", { length: 60 }),          // supplier invoice number — entered by hand
  dcNo: varchar("dc_no", { length: 60 }),            // supplier's delivery challan number — by hand
  // The incoming-material inspection (GrnInspection in lib/procurement.ts), as JSON.
  inspection: text("inspection"),
  poId: integer("po_id"),                            // nullable — GRN can be standalone
  poNo: integer("po_no"),                            // denormalised for display
  // Tax status, inherited from the PO. true = registered (15000 series),
  // false = unregistered (15000u series), null = unmarked/standalone.
  registered: boolean("registered"),
  date: date("date").notNull(),
  receivedBy: varchar("received_by", { length: 120 }),
  verifiedBy: varchar("verified_by", { length: 120 }),
  items: text("items").notNull().default("[]"),      // [{srNo,gatePassNo,supplierName,item,quantity,remarks}]
  // Invoice reminder (lib/invoiceReminder.ts): the last WhatsApp chase and who did it; a number typed for it.
  invoiceRemindedAt: timestamp("invoice_reminded_at"),
  invoiceRemindedBy: varchar("invoice_reminded_by", { length: 120 }),
  invoiceContactPhone: varchar("invoice_contact_phone", { length: 30 }),
  createdByUserId: integer("created_by_user_id"),
  createdByName: varchar("created_by_name", { length: 120 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// =====================
// PARTS STORE (spare-parts inventory)
// MOVED to the Job Tracker (2026-11-24): the Store's pages and routes are gone from this app. These tables STAY -
// the Job Tracker copies the data from them (read-only user store_reader). Do not drop them.
// Migrated from the standalone supreme-art-store-app. Column names match
// the live store DB exactly so historical data restores 1:1.
// Rows are scoped by `module` ('machinery' | 'consumables'); each module
// has its own categories, machines, and parts.
// =====================
export const storeCategories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  module: text("module").notNull().default("machinery"),
}, (t) => ({
  moduleName: uniqueIndex("categories_module_name_key").on(t.module, t.name),
}));

export const storeMachines = pgTable("machines", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  module: text("module").notNull().default("machinery"),
}, (t) => ({
  moduleName: uniqueIndex("machines_module_name_key").on(t.module, t.name),
}));

// People stock gets issued to who aren't on the payroll — a contractor, an
// outside workshop, a visiting engineer. Added from the store's "Issued To"
// picker itself: opening an HR record for someone who will never be an employee
// isn't the point, but the name still has to be spelled the same way every
// time. Shared by both store modules, since a person isn't module-specific.
export const storeRecipients = pgTable("store_recipients", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const storeParts = pgTable("parts", {
  id: serial("id").primaryKey(),
  sku: text("sku"),
  name: text("name").notNull(),
  category: text("category").notNull(),
  module: text("module").notNull().default("machinery"),
  machine: text("machine").default(""),         // comma-separated machine names (machinery module)
  // Consumables-only attributes — inks are tracked by brand/supplier and
  // stored on a numbered rack rather than tied to a machine.
  brand: text("brand").default(""),
  supplier: text("supplier").default(""),
  rackNo: text("rack_no").default(""),
  unit: text("unit").notNull().default("pcs"),
  // Fractional: consumables are weighed out (2.5 kg of ink), while parts
  // counted in pcs simply stay whole. See ensureStoreSchema().
  qty: doublePrecision("qty").notNull().default(0),
  minQty: integer("min_qty").notNull().default(0),
  description: text("description").default(""),
  imageUrl: text("image_url"),                  // Vercel Blob URL
  deletedAt: timestamp("deleted_at", { withTimezone: true }),  // soft delete (7-day trash)
});

export const storeTransactions = pgTable("transactions", {
  id: serial("id").primaryKey(),
  type: varchar("type", { length: 4 }).notNull(),      // 'in' | 'out'
  partId: integer("part_id").notNull().references(() => storeParts.id, { onDelete: "cascade" }),
  qty: doublePrecision("qty").notNull(),
  date: date("date").notNull(),
  ref: text("ref").default(""),
  notes: text("notes").default(""),
  issuedTo: text("issued_to").default(""),
  purpose: text("purpose").default(""),
  // Delivery / gate-pass challan number. One challan covers a whole bulk
  // entry, so every row saved together carries the same value.
  challanNo: text("challan_no").default(""),
});

// =====================
// CAPA — Corrective & Preventive Action Reports
// =====================
// Ported from the Job Tracker app. Standalone (not tied to a job card):
// Section 1 is filled by hand. Free-form fields live in `data` as JSON so the
// form can evolve without a migration; `status` and `issueDate` are hoisted
// into real columns so the list can filter/sort on them.
export const capaReports = pgTable("capa_reports", {
  id: serial("id").primaryKey(),
  capaRef: varchar("capa_ref", { length: 40 }).notNull(),   // e.g. CAPA-2026-01
  seq: integer("seq").notNull(),                             // running number within the year
  year: integer("year").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("open"), // open | in_progress | closed
  // customer = raised on a customer's complaint; internal = raised inside the factory (our own finding)
  capaType: varchar("capa_type", { length: 20 }).notNull().default("customer"),
  issueDate: date("issue_date"),                             // complaint date (internal: date raised)
  data: text("data").notNull().default("{}"),                // JSON blob of all form fields
  createdByUserId: integer("created_by_user_id"),
  createdByName: varchar("created_by_name", { length: 120 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  closedAt: timestamp("closed_at"),
});

// =====================
// FLEET (vehicle log book)
// =====================
// Replaces the paper log book kept per vehicle per month. A trip is one
// journey: outAt when the vehicle leaves the gate, inAt when it returns
// (null = still out, the same convention station_leaves uses for a person).
// Created by ensureFleetSchema() in lib/fleet.ts rather than a migration.

export const vehicles = pgTable("vehicles", {
  id: serial("id").primaryKey(),
  vehicleNo: varchar("vehicle_no", { length: 30 }).notNull(),  // "APR-1234"
  // Typed at the gate to start a trip. Its own space, so a vehicle and a
  // person may share the same digits.
  pin: varchar("pin", { length: 6 }),
  name: varchar("name", { length: 80 }).default(""),           // make / model
  type: varchar("type", { length: 20 }).notNull().default("car"), // car | van | bike | truck
  defaultDriverId: integer("default_driver_id").references(() => employees.id, { onDelete: "set null" }),
  active: boolean("active").notNull().default(true),           // retired keeps its history
  notes: text("notes").default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Who may drive which vehicle. The gate offers these names and no others — a
// list of three is a tap, a list of ninety is a search.
export const vehicleDrivers = pgTable("vehicle_drivers", {
  id: serial("id").primaryKey(),
  // Null means this driver drives every vehicle — the pool most yards run.
  // A row that names a vehicle is an extra allowed only on that one.
  vehicleId: integer("vehicle_id").references(() => vehicles.id, { onDelete: "cascade" }),
  // Null for a driver who isn't on the payroll — a hired driver, a
  // contractor's man. `name` is filled either way.
  employeeId: integer("employee_id").references(() => employees.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 160 }),
});

export const fleetTrips = pgTable("fleet_trips", {
  id: serial("id").primaryKey(),
  vehicleId: integer("vehicle_id").notNull().references(() => vehicles.id, { onDelete: "cascade" }),
  date: date("date").notNull(),                 // local day of the outward leg
  outAt: timestamp("out_at", { withTimezone: true }).notNull(),
  inAt: timestamp("in_at", { withTimezone: true }),
  driverId: integer("driver_id").references(() => employees.id, { onDelete: "set null" }),
  // The name as it stood on the day: so a page still reads after a driver
  // leaves, and so one who was never an employee reads at all.
  driverName: varchar("driver_name", { length: 160 }),
  destination: text("destination").default(""), // "Details of Journey"
  purpose: text("purpose").default(""),
  meterOut: integer("meter_out").notNull(),
  meterIn: integer("meter_in"),
  // Stored, not derived at read time: when a reading is corrected later the row
  // should say what it says rather than silently re-deriving and leaving the
  // history disagreeing with itself. Recomputed on every write to either.
  kmCovered: integer("km_covered"),
  remarks: text("remarks").default(""),
  // Written up afterwards (a date or time typed at the terminal): an earlier trip being entered, not someone
  // at the gate now - so it doesn't count as "out right now" while its return is still to be typed.
  backdated: boolean("backdated").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// The officers/officials travelling. Several per trip, so it's its own table.
// employeeId is nullable for someone off the payroll (a customer's man, a
// visitor); name is stored either way, so a page printed today still reads
// correctly after that person leaves the company.
export const fleetTripOfficers = pgTable("fleet_trip_officers", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id").notNull().references(() => fleetTrips.id, { onDelete: "cascade" }),
  employeeId: integer("employee_id").references(() => employees.id, { onDelete: "set null" }),
  name: varchar("name", { length: 160 }).notNull(),
});

// P.O.L. drawn. Its own record rather than a number on a trip row: fuel is
// drawn at a pump, not on a journey, and the monthly km/litre average needs
// the litres regardless of whether that day had a trip.
export const fuelEntries = pgTable("fuel_entries", {
  id: serial("id").primaryKey(),
  vehicleId: integer("vehicle_id").notNull().references(() => vehicles.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  litres: doublePrecision("litres").notNull().default(0),
  rate: doublePrecision("rate").notNull().default(0),
  amount: doublePrecision("amount").notNull().default(0),
  meterReading: integer("meter_reading"),
  drawnById: integer("drawn_by_id").references(() => employees.id, { onDelete: "set null" }),
  vendor: varchar("vendor", { length: 120 }).default(""),
  // Set when this entry came from a submitted PSO card rather than being typed
  // in by hand. Cascades, so the two can never drift apart.
  cardIssueId: integer("card_issue_id"),
  notes: text("notes").default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// =====================
// PSO FUEL CARDS
// =====================
// The card is what persists: it moves between vehicles, gets blocked, gets
// replaced, and its SN outlives all of it. Maintained on Station → Card
// Maintenance; the register of who took it out lives in pso_card_issues.

export const psoCards = pgTable("pso_cards", {
  id: serial("id").primaryKey(),
  sn: varchar("sn", { length: 40 }).notNull(),
  vehicleId: integer("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
  status: varchar("status", { length: 16 }).notNull().default("in_use"), // in_use | spare | blocked | lost
  // Who is holding the card, and since when. Custody lives on the card: it
  // changes hands independently of the fuel records, and a card stays out
  // across many of them. Null means it is in the drawer.
  heldById: integer("held_by_id").references(() => employees.id, { onDelete: "set null" }),
  heldByName: varchar("held_by_name", { length: 160 }),
  heldSince: date("held_since"),
  notes: text("notes").default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Who held a card, and when. psoCards says where a card is now; this says
// where it has been — handing a card on would otherwise overwrite the only
// record of who last had it.
export const psoCardCustody = pgTable("pso_card_custody", {
  id: serial("id").primaryKey(),
  cardId: integer("card_id").notNull().references(() => psoCards.id, { onDelete: "cascade" }),
  holderId: integer("holder_id").references(() => employees.id, { onDelete: "set null" }),
  holderName: varchar("holder_name", { length: 160 }).notNull(),
  takenDate: date("taken_date").notNull(),
  takenTime: varchar("taken_time", { length: 5 }),
  returnedDate: date("returned_date"),          // null = still in their hands
  returnedTime: varchar("returned_time", { length: 5 }),
});

// One row per time a card went out with a driver and came back. Dates and
// times are held apart because that is how the register is written and read.
export const psoCardIssues = pgTable("pso_card_issues", {
  id: serial("id").primaryKey(),
  cardId: integer("card_id").notNull().references(() => psoCards.id, { onDelete: "cascade" }),
  vehicleId: integer("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
  driverId: integer("driver_id").references(() => employees.id, { onDelete: "set null" }),
  driverName: varchar("driver_name", { length: 160 }),
  collectedDate: date("collected_date").notNull(),
  collectedTime: varchar("collected_time", { length: 5 }),   // "16:43"
  submittedDate: date("submitted_date"),                      // null = still out
  submittedTime: varchar("submitted_time", { length: 5 }),
  amount: doublePrecision("amount"),                          // Fuel (PKR)
  litres: doublePrecision("litres"),                          // from the slip; the km/litre average needs it
  rate: doublePrecision("rate"),                              // from the slip, rather than derived from amount ÷ litres
  // The bill slip's own number. Distinct from the card's number, which PSO
  // also prints on the slip — hence the same SN recurring in the old sheet.
  slipNo: varchar("slip_no", { length: 40 }),
  notes: text("notes").default(""),
  // The hand-over this fill was drawn under (see lib/fleet.ts). Null for a
  // record entered while the card was in the drawer.
  custodyId: integer("custody_id").references(() => psoCardCustody.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Money loaded onto a PSO card: an opening balance or a recharge. The card's
// balance is worked out from these and its fuel records (lib/cardBalance.ts),
// never stored.
export const psoCardTopups = pgTable("pso_card_topups", {
  id: serial("id").primaryKey(),
  cardId: integer("card_id").notNull().references(() => psoCards.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 10 }).notNull(),            // opening | topup
  date: date("date").notNull(),
  amount: doublePrecision("amount").notNull(),
  refNo: varchar("ref_no", { length: 60 }),
  createdBy: varchar("created_by", { length: 120 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Fleet screen settings, key → value. pso_low_balance: rupees.
export const fleetSettings = pgTable("fleet_settings", {
  key: varchar("key", { length: 60 }).primaryKey(),
  value: text("value").notNull(),
});

// Mid-day trips found in the fingerprint device's punches (lib/deviceTrips.ts),
// waiting for an admin on Station → Who's Out → Device trips. Nothing here
// counts toward hours: approving one as personal or official writes a normal
// station_leaves row (stationLeaveId), which the register counts as usual.
// status: pending | approved | left (left for the day, no trip) | dismissed |
// matched (the gate PIN already recorded it). kind: returned | no-return | still-out.
// Created on first use by ensureDeviceTripsTable() in lib/deviceTripsServer.ts.
export const stationDeviceTrips = pgTable("station_device_trips", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
  date: date("date").notNull(),                       // work day
  outAt: timestamp("out_at", { withTimezone: true }).notNull(),
  inAt: timestamp("in_at", { withTimezone: true }),
  kind: varchar("kind", { length: 12 }).notNull(),
  status: varchar("status", { length: 12 }).notNull().default("pending"),
  stationLeaveId: integer("station_leave_id"),
  decidedBy: varchar("decided_by", { length: 120 }),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({ uq: uniqueIndex("station_device_trips_emp_out_uq").on(t.employeeId, t.outAt) }));
