# My Methodology: Reimbursement Management System Backend

This document details the architectural approach, technical design, database schema, and state transitions used to build this backend.

## Architectural Approach

We followed **SOLID** design principles and clean separation of concerns. The application is broken down into modular layers:

```mermaid
graph TD
    Client[Client / Tester] -->|HTTP Cookie + JSON| App[app.js Express Entry]
    App -->|Cookie Parser| AuthMiddleware[auth.js Middleware]
    AuthMiddleware -->|Decoded Session| Router[Routes Layer]
    Router -->|Controllers| OnboardingController[onboardingController.js]
    Router -->|Controllers| EmployeeController[employeeController.js]
    Router -->|Controllers| ReimbursementController[reimbursementController.js]
    OnboardingController -->|SQL Queries| DB[pg.Pool Database]
    EmployeeController -->|SQL Queries| DB
    ReimbursementController -->|SQL Queries| DB
```

### Modular Layers:
1. **Entry & Server Setup (`src/server.js`)**: Starts the server on port 7002 and initializes configuration.
2. **App Configuration (`src/app.js`)**: Registers global middleware (CORS, Morgan, cookie-parser, JSON parser) and routes.
3. **Authentication Middleware (`src/middleware/auth.js`)**: Validates the JWT session cookie and attaches the logged-in user object (`id`, `name`, `email`, `role`) directly to the request object.
4. **Controllers**: Contain the core business logic, validating request payloads, checking authorization rules, and performing database operations.
5. **Database (`src/config/db.js`)**: Connects to the PostgreSQL instance via connection pooling.

---

## Database Schema Design

The relational model consists of three core tables to support role assignments and manager hierarchy:

```mermaid
erDiagram
    users ||--o| employee_assignments : "reports as subordinate"
    users ||--o| employee_assignments : "manages as RM"
    users ||--o{ reimbursements : "creates"
    
    users {
        int id PK
        string name
        string email UNIQUE
        string password
        string role "EMP, RM, APE, CFO"
        timestamp created_at
    }

    employee_assignments {
        int employee_id PK, FK "UNIQUE (reports to 1 RM)"
        int manager_id PK, FK
        timestamp created_at
    }

    reimbursements {
        int id PK
        int employee_id FK
        string title
        text description
        numeric amount
        string status "PENDING, APPROVED, REJECTED"
        string rm_approval "PENDING, APPROVED, REJECTED"
        string ape_approval "PENDING, APPROVED, REJECTED"
        string cfo_approval "PENDING, APPROVED, REJECTED"
        timestamp created_at
    }
```

---

## Reimbursement Approval State Flow

Reimbursement approvals follow a strict pipeline. The status updates dynamically based on the reviewer's role and previous approval states:

```mermaid
stateDiagram-v2
    [*] --> PENDING : Raised by Employee (EMP)
    
    state PENDING {
        [*] --> Awaiting_RM_Approval
        Awaiting_RM_Approval --> RM_Rejected : RM Rejects
        Awaiting_RM_Approval --> Awaiting_APE_Approval : RM Approves
        
        Awaiting_APE_Approval --> APE_Rejected : APE Rejects
    }
    
    RM_Rejected --> REJECTED
    APE_Rejected --> REJECTED
    
    Awaiting_APE_Approval --> APPROVED : APE Approves (EMP view turns APPROVED)
    
    state APPROVED {
        [*] --> Awaiting_CFO_Signoff
        Awaiting_CFO_Signoff --> CFO_Signoff_Approved : CFO Approves
        Awaiting_CFO_Signoff --> CFO_Signoff_Rejected : CFO Rejects
    }
    
    CFO_Signoff_Rejected --> REJECTED
    CFO_Signoff_Approved --> [*]
```

### Key Stage Constraints Enforced:
1. **Unassigned EMP Guard**: Employees cannot create reimbursements unless they are actively assigned to a manager.
2. **Sequential Stage Order**: APE cannot approve a reimbursement before the RM has approved it. CFO cannot sign off until the APE has approved it.
3. **Double-Approval Guard**: A user cannot approve a reimbursement twice or perform actions on a request that has reached a terminal status (`REJECTED` or fully approved).
