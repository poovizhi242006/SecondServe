# SecondServe — Unused Service Booking Recovery Platform

SecondServe recovers last-minute cancelled appointment slots automatically by matching released openings against a ranked customer waiting list and dispatching time-limited offers with transactional double-booking prevention.

## Three-Tier Architecture
1. **Presentation Layer (`frontend/`)**: Modular HTML5, CSS3 design system, and ES6+ JavaScript across Landing, Business, Customer, and Admin portals with Chart.js analytics.
2. **Application Layer (`backend/`)**: Java 21, Spring Boot 3, Spring Security (JWT), REST APIs, and the `AutomaticMatchingEngineService`.
3. **Database Layer (`MySQL 8`)**: Normalized relational schema with pessimistic row-level locking (`SELECT ... FOR UPDATE`) to guarantee zero double-bookings.

## Quick Frontend Demo (No Backend Required)
1. Open `frontend/index.html` with VS Code **Live Server** to test the interactive **Live Slot Recovery Simulator**.
2. Create business accounts at `frontend/register.html?role=BUSINESS` and customer accounts at `frontend/register.html?role=CUSTOMER`. Sign in through `frontend/business-login.html` or `frontend/login.html` respectively; Google sign-in creates the selected portal profile in Firebase when connected.
3. Use `frontend/admin-login.html` for admin access. On first run, follow its one-time setup link to create the single administrator account; public registration cannot create another admin.

The standalone frontend stores demo accounts and platform data in browser storage. Its admin role gate is for local prototyping, not a production security boundary. A public deployment must use server-side authentication, role authorization, and protected data APIs.

### Portal data sync
Business, customer, and admin pages share the same application state. Updates refresh open pages in the same browser through browser storage events and are published to Firestore for other browsers when Firebase is configured and its security rules permit access. All portal pages need to be served from the same origin for browser-local syncing; cross-device syncing requires a reachable Firestore database.

### Secure appointment payments
The customer checkout uses Razorpay Orders and verifies captured payments on the backend. Configure Razorpay test credentials and Firebase Admin access in the backend process environment; never put the Razorpay secret in frontend code or commit service-account credentials:

```powershell
$env:RAZORPAY_KEY_ID = "rzp_test_..."
$env:RAZORPAY_KEY_SECRET = "..."
$env:FIREBASE_PROJECT_ID = "your-firebase-project-id"
$env:GOOGLE_APPLICATION_CREDENTIALS = "C:\secure\firebase-service-account.json"
```

The Firebase service account must be allowed to read and update `secondserve_state/live_db`. Start the backend at the URL configured by `frontend/js/config.js`, then sign in to the customer portal with Firebase authentication. Payment orders use appointment fees from that shared Firestore state, and a receipt is available only after Razorpay reports the payment as captured and the backend verifies it.