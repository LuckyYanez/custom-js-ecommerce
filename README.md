# Foot Locker — Full-Stack Footwear E-Commerce Platform

A full-stack sneaker e-commerce storefront featuring **React 18 UI components**, **Supabase Authentication & Row-Level Security (RLS)**, **PayPal Sandbox server-side payment capture**, and **Philippine PSGC regional shipping calculation**.

**Live Demo:** https://portfolio-js-ecommerce.onrender.com/
---

## Key Features & Engineering Highlights

### 1. Zero-Trust Server-Side Order & Pricing Engine (`server.js`)
* **Price & Surcharge Integrity:** Client cart totals are never trusted. `POST /api/orders` recalculates base prices, active sale percentages, size surcharges, and free-shipping thresholds (`≥ ₱5,000`) directly against the server's master product catalog before generating a PayPal order.
* **Philippine PSGC Regional Shipping Matrix:** Dynamically loads Philippine regions, provinces, and cities/municipalities from the **PSGC Cloud API** and maps regional codes to server-verified shipping rates (`₱100` – `₱320`).
* **Atomic Stock Enforcement:** Tracks live size availability in Supabase (`product_inventory`) and executes an atomic PostgreSQL RPC (`decrement_product_stock`) upon payment capture to prevent overselling under concurrent requests.
* **First-Timer Promo Validation:** Validates `WELCOME20` (20% off) against historical paid orders in Supabase (`payment_status = 'PAID'`) on both the coupon validation endpoint and order creation endpoint.

### 2. React 18 Interactive Islands (`store-react-widgets.js` & `account-orders.js`)
* **`<LiveSearchBar />`:** Real-time catalog filtering (`useMemo` + `useEffect`) across product names, brands, colorways, and gender, including archived/discontinued product detection.
* **`<WishlistManager />`:** Account-linked wishlist persisted in Supabase (`public.wishlists`) with optimistic UI heart toggles and a slide-out wishlist drawer.
* **`<AccountOrderHistory />`:** Cart-style order history with product thumbnails, `PAID` vs. `DECLINED` payment states, `PENDING` vs. `COMPLETED` fulfillment tracking, self-service order cancellation, itemized receipt modal previews, and 5-item pagination.

### 3. Authentication & Multi-User Isolation (`supabase-config.js`)
* **Supabase Auth & RLS:** Protects `orders`, `order_items`, `wishlists`, and `product_inventory` with PostgreSQL Row-Level Security policies so users can only access and manage their own records.
* **User-Scoped Client State:** Isolates shopping carts and delivery profiles per authenticated user ID so multiple accounts on the same browser never leak cart items or saved addresses.

---

## Tech Stack

* **Frontend:** HTML5, CSS3, JavaScript (ES6+), React 18 (UMD Hooks & `ReactDOM.createRoot`)
* **Backend:** Node.js, Express.js
* **Database & Auth:** Supabase (PostgreSQL, Auth, Row-Level Security, RPC Functions)
* **Payments:** PayPal JS SDK (Smart Buttons & Hosted Card Fields) + PayPal REST API v2 (`/v2/checkout/orders`)
* **Deployment:** Render Web Service

---

## Testing the Checkout Flow (Sandbox)

1. **Create an Account or Sign In:** Visit `/account.html` to register or log in (saved delivery addresses auto-fill on checkout).
2. **Apply First-Timer Coupon:** Enter `WELCOME20` at checkout for 20% off your first paid order.
3. **PayPal Sandbox Checkout:** Use any PayPal Sandbox buyer account or PayPal Sandbox test card to complete payment, view the itemized receipt modal, and inspect or cancel the order under **Account -> Orders**.

---

## Local Setup & Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com
   cd custom-js-ecommerce
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   Create a `.env` file in the root directory:
   ```env
   PORT=5000
   SUPABASE_URL=your_supabase_project_url
   SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
   PAYPAL_CLIENT_ID=your_paypal_sandbox_client_id
   PAYPAL_CLIENT_SECRET=your_paypal_sandbox_client_secret
   PAYPAL_API=https://paypal.com
   ```

4. **Run the development server:**
   ```bash
   npm start
   ```
   Open `http://localhost:5000` in your browser.