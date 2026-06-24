# My Methodology: Reimbursement Management System Backend

This document provides a comprehensive breakdown of the architecture, database design, request routing, validation workflows, and state transitions implemented in the backend.

---

## 1. Architectural Approach & Layered Design

We implemented a layered, modular architecture following **SOLID** principles to ensure high maintainability, strict separation of concerns, and ease of testing.

```mermaid
graph TD
    Client[Client / Automated Tester] -->|Request with Cookies & JSON| Server[src/server.js: Server Entry]
    Server --> App[src/app.js: Express Configuration]
    App --> CookieParser[cookie-parser Middleware]
    CookieParser --> Router[Routes Layer: src/routes/]
    
    subgraph Routes & Auth
        Router --> OnboardingRoutes[onboarding.js]
        Router --> AuthMiddleware[auth.js Middleware: JWT Verification]
        AuthMiddleware --> ProtectedRoutes[Protected Routes]
        ProtectedRoutes --> RolesRoutes[roles.js]
        ProtectedRoutes --> EmployeesRoutes[employees.js]
        ProtectedRoutes --> ReimbursementRoutes[reimbursements.js]
    end

    subgraph Controllers Layer
        OnboardingRoutes --> OnboardingController[onboardingController.js]
        RolesRoutes --> EmployeeController[employeeController.js]
        EmployeesRoutes --> EmployeeController
        ReimbursementRoutes --> ReimbursementController[reimbursementController.js]
    end

    subgraph Database Layer
        OnboardingController --> DB[src/config/db.js: pg Connection Pool]
        EmployeeController --> DB
        ReimbursementController --> DB
    end
```

### Detailed Layer Breakdown:
- **Server Entry (`src/server.js`)**: Initializes configuration by loading environment variables from `.env` and boots up the HTTP server on the required port (`7002`).
- **Application Scaffold (`src/app.js`)**: Sets up global middlewaring including CORS (with cookie sharing enabled), logger (`morgan`), body parsers, and cookie parsing. Handles mounting all routing layers under the `/rest` namespace.
- **Security & Authorization Middleware (`src/middleware/auth.js`)**:
  - `authenticate`: Extracts and decodes the JWT token from the HTTP-only cookie. To prevent stale-role attacks, it executes a quick query to fetch the freshest user role from the database.
  - `authorize`: Enforces role-based permissions (`EMP`, `RM`, `APE`, `CFO`) dynamically.
- **Controllers Layer (`src/controllers/`)**: Encapsulates core business logic, query generation, response packaging, and handles validation/errors.
- **Database Access (`src/config/db.js`)**: Manages reusable PostgreSQL connections via pooling (`pg.Pool`).

---

## 2. Relational Database Schema

The database model is composed of three interconnected tables representing users, reporting hierarchies, and reimbursement claims.

```mermaid
erDiagram
    users ||--o| employee_assignments : "reports as subordinate (employee_id)"
    users ||--o| employee_assignments : "manages subordinate (manager_id)"
    users ||--o{ reimbursements : "creates (employee_id)"
    
    users {
        int id PK "SERIAL"
        string name "VARCHAR(255)"
        string email UNIQUE "VARCHAR(255)"
        string password "VARCHAR(255) Hashed"
        string role "VARCHAR(50) DEFAULT 'EMP'"
        timestamp created_at "DEFAULT CURRENT_TIMESTAMP"
    }

    employee_assignments {
        int employee_id PK, FK "INT UNIQUE (Each EMP reports to exactly 1 RM)"
        int manager_id PK, FK "INT (References RM user id)"
        timestamp created_at "DEFAULT CURRENT_TIMESTAMP"
    }

    reimbursements {
        int id PK "SERIAL"
        int employee_id FK "INT (References EMP user id)"
        string title "VARCHAR(255)"
        text description "TEXT"
        numeric amount "DECIMAL(10,2)"
        string status "VARCHAR(50) DEFAULT 'PENDING'"
        string rm_approval "VARCHAR(50) DEFAULT 'PENDING'"
        string ape_approval "VARCHAR(50) DEFAULT 'PENDING'"
        string cfo_approval "VARCHAR(50) DEFAULT 'PENDING'"
        timestamp created_at "DEFAULT CURRENT_TIMESTAMP"
    }
```

---

## 3. Core Workflows & Logic Flowcharts

### A. Onboarding Flow (Registration & Login)
Ensures domain compliance and security by enforcing registry rules and hashing passwords.

```mermaid
flowchart TD
    Start[User Request] --> DomainCheck{Does email end with '@org.com'?}
    DomainCheck -->|No| Reject[Return 400 Bad Request]
    DomainCheck -->|Yes| ActionType{Is Register or Login?}
    
    ActionType -->|Register| DBCheck{Does user already exist?}
    DBCheck -->|Yes| Reject
    DBCheck -->|No| Hash[Hash Password using bcryptjs]
    Hash --> Save[Insert into DB with default role 'EMP']
    Save --> Success[Return 201 Success Response]
    
    ActionType -->|Login| Fetch[Fetch user from DB by Email]
    Fetch --> PasswordCheck{Does hashed password match?}
    PasswordCheck -->|No| AuthError[Return 401 Unauthorized]
    PasswordCheck -->|Yes| SignJWT[Sign JWT containing user credentials]
    SignJWT --> SetCookie[Set HTTP-only session cookie 'token']
    SetCookie --> LoginSuccess[Return 200 Success Response]
```

### B. Employee Assignment Manager Flow (CFO only)
Organizes reporting lines in the company structure while enforcing strict role boundaries.

```mermaid
flowchart TD
    Start[CFO Assignment Request] --> ValidateInputs{Are userId and managerId provided?}
    ValidateInputs -->|No| Error400[Return 400 Bad Request]
    ValidateInputs -->|Yes| CheckSelf{Are employee and manager IDs same?}
    CheckSelf -->|Yes| Error400
    CheckSelf -->|No| FetchEmp[Fetch Employee from DB]
    
    FetchEmp --> EmpExists{Does employee exist and role is EMP?}
    EmpExists -->|No| Error400
    EmpExists -->|Yes| FetchMgr[Fetch Manager from DB]
    
    FetchMgr --> MgrExists{Does manager exist and role is RM?}
    MgrExists -->|No| Error400
    MgrExists -->|Yes| DBWrite[Upsert employee_assignments row using ON CONFLICT employee_id]
    DBWrite --> Success[Return 200 Success]
```

### C. Reimbursement Creation & Approval Pipeline
Implements the core state machine, validation guards, and sequential checks.

```mermaid
flowchart TD
    Start[Reimbursement Request] --> RoleCheck{Is requesting user an EMP?}
    RoleCheck -->|No| Error403[Return 403 Forbidden]
    RoleCheck -->|Yes| AmtCheck{Is amount positive and valid?}
    AmtCheck -->|No| Error400[Return 400 Bad Request]
    AmtCheck -->|Yes| MgrCheck{Is employee assigned to a Manager?}
    MgrCheck -->|No| Error400Guard[Return 400 Guard: Unassigned Employee cannot raise claims]
    MgrCheck -->|Yes| DBWrite[Insert Reimbursement status 'PENDING']
    DBWrite --> Success201[Return 201 Created]

    classDef guard fill:#ffcccc,stroke:#ff0000,stroke-width:2px;
    class Error400Guard guard;
```

#### Multi-Stage Approval Pipeline Flow (`PATCH /rest/reimbursements`):
When a reviewer acts on a pending claim, it must follow this exact transition logic:

```mermaid
stateDiagram-v2
    [*] --> PENDING_STAGE_1 : EMP Creates Claim
    
    state PENDING_STAGE_1 {
        [*] --> Awaiting_RM
        Awaiting_RM --> RM_Rejected : RM Rejects
        Awaiting_RM --> Awaiting_APE : RM Approves
    }

    state PENDING_STAGE_2 {
        Awaiting_APE --> APE_Rejected : APE Rejects
        Awaiting_APE --> APPROVED_BY_APE : APE Approves (Claim Status turns APPROVED)
    }

    state FINALIZED_STAGE_3 {
        APPROVED_BY_APE --> CFO_Rejected : CFO Rejects
        APPROVED_BY_APE --> CFO_Approved : CFO Approves (CFO signoff complete)
    }

    RM_Rejected --> REJECTED
    APE_Rejected --> REJECTED
    CFO_Rejected --> REJECTED

    REJECTED --> [*]
    CFO_Approved --> [*]
```

---

## 4. API Endpoints Specification & Permissions Matrix

| Method | Endpoint | Allowed Roles | Request Body (JSON) | Description / Core Behavior |
|:---|:---|:---|:---|:---|
| **POST** | `/rest/onboardings/register` | Public | `{ name, email, password }` | Creates user account. Default role: `EMP`. Restricts domain to `@org.com`. |
| **POST** | `/rest/onboardings/login` | Public | `{ email, password }` | Authenticates user, signs JWT, and returns HTTP-only session cookie. |
| **POST** | `/rest/onboardings/logout` | Public | *None* | Clears HTTP-only session cookies. |
| **POST** | `/rest/roles/assign` | `CFO` | `{ userId, role }` | Assigns a new role (`EMP`, `RM`, `APE`, `CFO`). Cleans up obsolete assignments. |
| **GET** | `/rest/employees` | `RM`, `APE`, `CFO` | *None* | Returns employees list. Filtering: **RM** (direct reports only); **APE** (EMPs and RMs); **CFO** (everyone). |
| **POST** | `/rest/employees/assign` | `CFO` | `{ userId, managerId }` | Establishes a reporting relationship. Enforces role checks. |
| **DELETE** | `/rest/employees/assign` | `CFO` | `{ userId, managerId }` | Removes the reporting relationship between EMP and RM. |
| **POST** | `/rest/reimbursements` | `EMP` | `{ title, description, amount }` | Creates new claim. Enforces unassigned employee guard. |
| **PATCH** | `/rest/reimbursements` | `RM`, `APE`, `CFO` | `{ userId, status }` | Reviews pending claims (Approves/Rejects). Validates stage order and double approval. |
| **GET** | `/rest/reimbursements` | All Roles | *None* | Lists claims: **EMP** (own); **RM** (pending subordinates); **APE** (pending APE/approved by RM); **CFO** (approved by APE). |
| **GET** | `/rest/reimbursements/:userId` | `RM`, `CFO` | *None (Param)* | Lists target employee's claims. Enforces subordinate access control. |
