require('dotenv').config();
const { randomUUID } = require('crypto');
const express = require('express');
const cors = require('cors');
const path = require('path'); 
const productCatalog = require('./products.json');
const db = require('./db');

const { createClient } = require('@supabase/supabase-js');

const supabaseAdmin = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY
);

const app = express();
const PORT = process.env.PORT || 5000;

// ENV VALUES
const PAYPAL_CLIENT_ID = process.env.PAYPAL_CLIENT_ID;
const PAYPAL_SECRET = process.env.PAYPAL_SECRET;
const PAYPAL_API = "https://api-m.sandbox.paypal.com";

app.use(cors());
app.use(express.json());

// HELPER: Internal method generating secure transaction access tokens
async function generatePayPalAccessToken() {
    try {
        console.log("PayPal API:", PAYPAL_API);
console.log("Client ID loaded:", Boolean(PAYPAL_CLIENT_ID));
console.log("Client Secret loaded:", Boolean(PAYPAL_SECRET));
console.log("Client ID length:", PAYPAL_CLIENT_ID?.length ?? 0);
console.log("Client Secret length:", PAYPAL_SECRET?.length ?? 0);
        if (!PAYPAL_CLIENT_ID || !PAYPAL_SECRET) {
            console.error(" CRITICAL: PAYPAL_CLIENT_ID or PAYPAL_SECRET environment keys are undefined.");
            return null;
        }

        const auth = Buffer.from(`${PAYPAL_CLIENT_ID.trim()}:${PAYPAL_SECRET.trim()}`).toString("base64");
        console.log(" Contacting PayPal Sandbox for secure access token...");
        

        const response = await fetch(`${PAYPAL_API}/v1/oauth2/token`, {
            method: "POST",
            headers: {
                "Authorization": `Basic ${auth}`,
                "Content-Type": "application/x-www-form-urlencoded"
            },
            body: "grant_type=client_credentials"
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error(` PAYPAL AUTH REJECTION (${response.status}):`, errorText);
            return null;
        }
        
        const data = await response.json();
        console.log(" SUCCESS: Received fresh Access Token from PayPal.");
        return data.access_token;
    } catch (err) {
        console.error(" ACCESS TOKEN EXCEPTION CRASH:", err.message);
        return null;
    }
}

function initializeCouponInteraction() {
    const btn = document.getElementById('apply-coupon-btn');
    const input = document.getElementById('coupon-code-input');
    const feedback = document.getElementById('coupon-feedback-message');

    if (!btn || !input) return;

    btn.addEventListener('click', async () => {
        const code = input.value.trim().toUpperCase();
        const email = document.getElementById('reg-email')?.value.trim() || '';

        if (code === '') {
            activeCouponRate = 0;
            feedback.textContent = '';
            renderCheckoutOrderSummary();
            return;
        }

        feedback.textContent = 'Checking coupon eligibility...';
        feedback.style.color = '#555';

        try {
            const res = await fetch('/api/coupons/validate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ code, email })
            });
            const data = await res.json();

            if (res.ok && data.valid) {
                activeCouponRate = data.rate || 0.20;
                feedback.textContent = data.message;
                feedback.style.color = '#2ecc71';
            } else {
                activeCouponRate = 0;
                feedback.textContent = data.message || 'Coupon cannot be applied.';
                feedback.style.color = '#e74c3c';
            }
        } catch (err) {
            activeCouponRate = 0;
            feedback.textContent = 'Unable to verify coupon right now.';
            feedback.style.color = '#e74c3c';
        }

        renderCheckoutOrderSummary();
    });
}
// ------------------------------------------------------------------------
//  API ENDPOINT A: Create Order (Enforces Strict Regional Matrices & Surcharges)
app.post('/api/orders', async (req, res) => {
    try {
        const { cartItems, regionCode, couponCode, shipping, customerEmail, userId } = req.body;
        const normalizedEmail = String(customerEmail || '').trim().toLowerCase();
        
        console.log(" PayPal order request:", {
            regionCode,
            cartItemsReceived: Array.isArray(cartItems),
            itemCount: Array.isArray(cartItems) ? cartItems.length : 0
        });
        
        //  CRITERIA 1: Check basic structure and array type
        if (!cartItems || !Array.isArray(cartItems) || cartItems.length === 0) {
            console.error(" STATE REJECTION: Missing or malformed cartItems array.");
            return res.status(400).json({ error: "Cart validation failed: Missing or invalid cart content." });
        }

        let calculatedTotal = 0;
        const validatedItems = [];
        
        // Loop through each item to perform data sanity checks
        for (const userItem of cartItems) {
            
            // CRITERIA 2: Enforce strict parameter key verification
            if (!userItem.id || !userItem.size || userItem.quantity === undefined) {
                console.error(" STATE REJECTION: Item object structure is missing required parameters.");
                return res.status(400).json({ error: "Cart validation failed: Item schema parameters are malformed." });
            }

            // CRITERIA 3: Sanitize and enforce positive whole number integer limits on quantity
            const itemQty = parseInt(userItem.quantity, 10);
            if (isNaN(itemQty) || itemQty <= 0) {
                console.error(` STATE REJECTION: Malicious or zero quantity submitted (${userItem.quantity}).`);
                return res.status(400).json({ error: "Cart validation failed: Product quantity must be a positive integer." });
            }

            // Look up the product in our trusted products.json file using its ID
            const trueProduct = productCatalog.find(p => p.id === userItem.id);
            if (!trueProduct) {
                console.error(` STATE REJECTION: Submitted Product ID (${userItem.id}) does not exist in master catalog.`);
                return res.status(400).json({ error: "Cart validation failed: One or more selected items are invalid." });
            }

            // Calculate true unit cost mapping out active discount sale properties
            let finalUnitPrice = trueProduct.price;
            if (trueProduct.isOnSale && trueProduct.saleDiscountPercentage) {
                finalUnitPrice = trueProduct.price * (1 - (trueProduct.saleDiscountPercentage / 100));
            }

            // Size Surcharge Logic Integration
            if (String(trueProduct.status || '').toLowerCase() === 'discontinued') {
                return res.status(409).json({
                    error: `${trueProduct.name} is no longer available for purchase.`
                });
            }

            // Size Surcharge & Live Stock Check
            let sizeSurcharge = 0;
            let catalogSizeStock = 0;

            if (trueProduct.sizes && Array.isArray(trueProduct.sizes)) {
                const matchedSizeObj = trueProduct.sizes.find(s => String(s.size) === String(userItem.size));
                if (!matchedSizeObj) {
                    return res.status(400).json({
                        error: `Size US ${userItem.size} is invalid for ${trueProduct.name}.`
                    });
                }
                if (matchedSizeObj.surcharge) {
                    sizeSurcharge = parseFloat(matchedSizeObj.surcharge);
                }
                catalogSizeStock = Number(matchedSizeObj.stock ?? 0);
            }

            // Check live stock in Supabase product_inventory (falls back to products.json stock if not seeded yet)
            const { data: invRow } = await supabaseAdmin
                .from('product_inventory')
                .select('stock')
                .eq('product_id', String(trueProduct.id))
                .eq('size', String(userItem.size))
                .maybeSingle();

            const availableStock = invRow ? Number(invRow.stock) : catalogSizeStock;

            if (availableStock < itemQty) {
                return res.status(409).json({
                    error: `Insufficient stock for ${trueProduct.name} (Size US ${userItem.size}). Only ${availableStock} left.`
                });
            }
            
            const finalItemUnitPrice = Number(
    (finalUnitPrice + sizeSurcharge).toFixed(2)
);

calculatedTotal += finalItemUnitPrice * itemQty;

validatedItems.push({
    product_id: String(trueProduct.id),
    product_name: String(
        trueProduct.name ||
        trueProduct.title ||
        userItem.name ||
        trueProduct.id
    ),
    size: String(userItem.size),
    quantity: itemQty,
    unit_price: finalItemUnitPrice
});
        }

        // CRITERIA 4: Prevent logical arithmetic underflows
        if (calculatedTotal <= 0) {
            console.error(" STATE REJECTION: Resulting total calculation is zero or negative.");
            return res.status(400).json({ error: "Cart validation failed: Total checkout value must be greater than 0 PHP." });
        }

        // ====================================================================
        //  FIXED: STRICT REGIONAL LOGISTICS VALIDATION LAYER
        // ====================================================================
        let computedShippingFee = 0;
        const freeShippingThreshold = 5000;
        const serverShippingRates = {
            "130000000": 100, // National Capital Region
            "040000000": 140, // Region IV-A CALABARZON
            "030000000": 150, // Region III Central Luzon
            "170000000": 220, // MIMAROPA Region
            "010000000": 180, // Region I Ilocos
            "020000000": 180, // Region II Cagayan Valley
            "050000000": 190, // Region V Bicol
            "140000000": 190, // Cordillera Administrative Region
            "060000000": 250, // Region VI Western Visayas
            "070000000": 250, // Region VII Central Visayas
            "080000000": 260, // Region VIII Eastern Visayas
            "090000000": 300, // Region IX Zamboanga Peninsula
            "100000000": 300, // Region X Northern Mindanao
            "110000000": 300, // Region XI Davao Region
            "120000000": 310, // Region XII SOCCSKSARGEN
            "160000000": 320, // Region XIII Caraga
            "150000000": 320  // BARMM Muslim Mindanao
        };

        // If the regional parameter is missing or completely unmapped, refuse the order context entry
        if (!regionCode || serverShippingRates[regionCode] === undefined) {
            console.error(` REGION SCHEMA REJECTION: Refusing malformed or unmapped regionCode parameter: "${regionCode}"`);
            return res.status(400).json({ 
                error: "Cart validation failed: A valid shipping destination region code is required to authorize order values." 
            });
        }

        // Apply true geographic cost parameters or check if they cleared the 5k free freight gate
// Keep your existing free-shipping rule:
// Shipping eligibility is based on the product subtotal BEFORE discount.
computedShippingFee =
    calculatedTotal >= freeShippingThreshold
        ? 0
        : serverShippingRates[regionCode];

// Validate the coupon on the server.
const normalizedCouponCode = String(couponCode || "")
    .trim()
    .toUpperCase();

let discountAmount = 0;

if (normalizedCouponCode) {
    if (normalizedCouponCode !== "WELCOME20") {
        return res.status(400).json({ error: "Invalid coupon code." });
    }

    if (!normalizedEmail) {
        return res.status(400).json({
            error: "An email address is required to verify first-timer coupon eligibility."
        });
    }

    const { data: priorOrders, error: couponCheckError } = await supabaseAdmin
        .from('orders')
        .select('id')
        .eq('customer_email', normalizedEmail)
        .eq('status', 'PAID')
        .limit(1);

    if (couponCheckError) {
        console.error("Coupon eligibility check failed:", couponCheckError);
        return res.status(500).json({ error: "Unable to verify coupon eligibility." });
    }

    if (priorOrders && priorOrders.length > 0) {
        return res.status(409).json({
            error: "WELCOME20 is for first-time orders only and has already been used with this email."
        });
    }

    discountAmount = calculatedTotal * 0.20;
}

// Calculate the discounted product subtotal.
const discountedSubtotal = Math.max(
    0,
    calculatedTotal - discountAmount
);

// Shipping is added after the coupon discount.
const grandFinalTotal = (
    discountedSubtotal + computedShippingFee
).toFixed(2);

console.log(" PayPal total calculation:", {
    originalSubtotal: calculatedTotal.toFixed(2),
    couponCode: normalizedCouponCode || "(none)",
    discount: discountAmount.toFixed(2),
    shipping: computedShippingFee.toFixed(2),
    grandTotal: grandFinalTotal
});
const accessToken = await generatePayPalAccessToken();

if (!accessToken) {
    console.error(" ACCESS TOKEN GENERATION FAILED!");
    return res.status(500).json({
        error: "Failed to authenticate with PayPal."
    });
}

        const hasValidShipping = Boolean(
            shipping &&
            shipping.address_line_1 &&
            shipping.admin_area_2
        );

const response = await fetch(`${PAYPAL_API}/v2/checkout/orders`, {
    method: "POST",
    headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "application/json"
    },
    body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [{
            amount: {
                currency_code: "PHP",
                value: grandFinalTotal,
                breakdown: {
                    item_total: {
                        currency_code: "PHP",
                        value: discountedSubtotal.toFixed(2)
                    },
                    shipping: {
                        currency_code: "PHP",
                        value: computedShippingFee.toFixed(2)
                    }
                }
            },
            ...(hasValidShipping && {
                shipping: {
                    type: "SHIPPING",
                    name: {
                        full_name: shipping.full_name
                    },
                    address: {
                        address_line_1: shipping.address_line_1,
                        address_line_2: shipping.address_line_2 || "",
                        admin_area_2: shipping.admin_area_2,
                        admin_area_1: shipping.admin_area_1,
                        postal_code: shipping.postal_code,
                        country_code: shipping.country_code || "PH"
                    }
                }
            })
        }],
    // ADD THIS BLOCK: Overrides PayPal's defaults to force your provided address layout
    application_context: {
        shipping_preference: hasValidShipping ? "SET_PROVIDED_ADDRESS" : "NO_SHIPPING"
    }
})  
});

       const orderData = await response.json();

if (!response.ok) {
    console.error(" PAYPAL ORDER CREATION REFUSED:", orderData);
    return res.status(response.status).json(orderData);
}

// Save the order and its products before allowing checkout to continue.
const databaseOrderId = randomUUID();
const receiptToken = randomUUID();
const now = new Date().toISOString();

const savedShippingAddress = shipping
    ? {
          unit: shipping.address_line_1 || '',
          barangay: shipping.address_line_2 || '',
          city: shipping.admin_area_2 || '',
          region: shipping.admin_area_1 || '',
          zip: shipping.postal_code || ''
      }
    : null;

const { error: orderInsertError } = await supabaseAdmin
    .from('orders')
    .insert({
        id: databaseOrderId,
        user_id: userId || null,
        paypal_order_id: orderData.id,
        receipt_token: receiptToken,
        payment_status: 'UNPAID',
        status: 'PENDING',
        currency: 'PHP',
        subtotal: Number(calculatedTotal.toFixed(2)),
        discount_amount: Number(discountAmount.toFixed(2)),
        shipping_cost: Number(computedShippingFee.toFixed(2)),
        total: Number(grandFinalTotal),
        customer_email: normalizedEmail || null,
        payment_method: 'PayPal',
        shipping_address: savedShippingAddress,
        created_at: now,
        updated_at: now
    });

if (orderInsertError) {
    console.error(' SUPABASE ORDER INSERT FAILED:', orderInsertError);
    return res.status(500).json({
        error: 'The order could not be saved. Please contact support before retrying payment.'
    });
}

const orderItemsToInsert = validatedItems.map(item => ({
    id: randomUUID(),
    order_id: databaseOrderId,
    product_id: item.product_id,
    product_name: item.product_name,
    size: item.size,
    quantity: item.quantity,
    unit_price: item.unit_price,
    created_at: now
}));

const { error: itemsInsertError } = await supabaseAdmin
    .from('order_items')
    .insert(orderItemsToInsert);

if (itemsInsertError) {
    console.error(' SUPABASE ORDER ITEMS INSERT FAILED:', itemsInsertError);

    // Remove the incomplete order record. Payment has not been captured yet.
    const { error: cleanupError } = await supabaseAdmin
        .from('orders')
        .delete()
        .eq('id', databaseOrderId);

    if (cleanupError) {
        console.error(' FAILED TO CLEAN UP INCOMPLETE ORDER:', cleanupError);
    }

    return res.status(500).json({
        error: 'The order items could not be saved. Payment has not been captured by this endpoint.'
    });
}

console.log(' SUPABASE ORDER SAVED:', databaseOrderId);
console.log(' SUPABASE ORDER ITEMS SAVED:', orderItemsToInsert.length);
console.log(` SUCCESS: Generated PayPal order ID: ${orderData.id}`);

res.json(orderData);
    } catch (err) {
        console.error(" CRITICAL EXCEPTION INSIDE VALIDATED /api/orders LOOP:", err.message);
        res.status(500).json({ error: err.message });
    }
});


// ------------------------------------------------------------------------
// API ENDPOINT B: Capture Order
// ------------------------------------------------------------------------
app.post('/api/orders/:orderId/capture', async (req, res) => {
    try {
        const { orderId } = req.params;

        console.log(` Received capture instruction for Order ID: ${orderId}`);

        // Find the matching order saved by Endpoint A.
        const { data: savedOrder, error: lookupError } = await supabaseAdmin
            .from('orders')
            .select('id, paypal_order_id, total, currency, status, receipt_token')
            .eq('paypal_order_id', orderId)
            .maybeSingle();

        if (lookupError) {
            console.error(' SUPABASE ORDER LOOKUP FAILED:', lookupError);
            return res.status(500).json({
                error: 'Could not verify the saved order.'
            });
        }

        if (!savedOrder) {
            console.error(' NO SAVED ORDER FOUND FOR PAYPAL ID:', orderId);
            return res.status(404).json({
                error: 'No matching saved order was found. Payment was not captured by this request.'
            });
        }

        // Do not try to capture an order already marked completed in our database.
        if (savedOrder.status === 'COMPLETED') {
            return res.json({
                status: 'COMPLETED',
                databaseOrderId: savedOrder.id,
                receiptToken: savedOrder.receipt_token,
                message: 'This order has already been completed.'
            });
        }

        const accessToken = await generatePayPalAccessToken();

        if (!accessToken) {
            console.error(" ACCESS TOKEN GENERATION FAILED!");
            return res.status(500).json({
                error: "Failed to authenticate with PayPal."
            });
        }

        const response = await fetch(
            `${PAYPAL_API}/v2/checkout/orders/${orderId}/capture`,
            {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${accessToken}`,
                    "Content-Type": "application/json"
                }
            }
        );

        const captureData = await response.json();

        // 1. If PayPal DECLINED or failed the capture:
        if (!response.ok || captureData.status !== 'COMPLETED') {
            await supabaseAdmin
                .from('orders')
                .update({
                    payment_status: 'DECLINED',
                    status: 'DECLINED',
                    updated_at: new Date().toISOString()
                })
                .eq('paypal_order_id', orderId);

            console.warn(` PAYPAL CAPTURE DECLINED FOR ORDER: ${orderId}`);
            return res.status(response.status || 400).json({
                error: captureData.message || 'Payment was declined by PayPal.',
                details: captureData
            });
        }

        // 2. If PayPal SUCCEEDED (captureData.status === 'COMPLETED'):
        const captureId =
            captureData.purchase_units?.[0]?.payments?.captures?.[0]?.id || captureData.id;

        // Verify the captured amount and currency against the saved order.
        const capturedAmount = Number(completedCapture.amount?.value);
        const expectedAmount = Number(savedOrder.total);
        const capturedCurrency = completedCapture.amount?.currency_code;

        if (
            !Number.isFinite(capturedAmount) ||
            Math.abs(capturedAmount - expectedAmount) > 0.001 ||
            capturedCurrency !== savedOrder.currency
        ) {
            console.error(' CAPTURE AMOUNT/CURRENCY MISMATCH:', {
                expectedAmount,
                expectedCurrency: savedOrder.currency,
                capturedAmount,
                capturedCurrency,
                orderId
            });

            return res.status(409).json({
                error: 'The captured payment does not match the saved order. Please contact support; do not pay again.'
            });
        }

        // Payment is confirmed. Update the existing order instead of inserting a duplicate.
        const { error: updateError } = await supabaseAdmin
            .from('orders')
            .update({
                status: 'PENDING',
                updated_at: new Date().toISOString()
            })
            .eq('id', savedOrder.id);

        if (updateError) {
            console.error(' PAYMENT CAPTURED BUT ORDER UPDATE FAILED:', updateError);

            return res.status(500).json({
                error: 'PayPal captured the payment, but the order status could not be updated. Do not pay again; contact support.',
                paymentCaptured: true,
                databaseOrderId: savedOrder.id
            });
        }

        console.log(` SUCCESS: PayPal captured order ${orderId}`);
        console.log(` SUPABASE ORDER MARKED COMPLETED: ${savedOrder.id}`);
        const { data: capturedItems } = await supabaseAdmin
            .from('order_items')
            .select('product_id, size, quantity')
            .eq('order_id', savedOrder.id);

        for (const item of (capturedItems || [])) {
            // Ensure row exists in product_inventory before decrementing (seeds from products.json on first purchase)
            const catalogProd = productCatalog.find(p => String(p.id) === String(item.product_id));
            const catalogSize = catalogProd?.sizes?.find(s => String(s.size) === String(item.size));
            const initialStock = Number(catalogSize?.stock ?? 0);

            await supabaseAdmin
                .from('product_inventory')
                .upsert(
                    { product_id: String(item.product_id), size: String(item.size), stock: initialStock },
                    { onConflict: 'product_id,size', ignoreDuplicates: true }
                );

            const { data: deducted, error: stockErr } = await supabaseAdmin.rpc('decrement_product_stock', {
                p_product_id: String(item.product_id),
                p_size: String(item.size),
                p_qty: Number(item.quantity)
            });

            if (stockErr || !deducted) {
                console.warn('Stock deduction warning after capture:', { orderId: savedOrder.id, item, stockErr });
            }
        }

        res.json({
            ...captureData,
            databaseOrderId: savedOrder.id,
            receiptToken: savedOrder.receipt_token
        });

    } catch (err) {
        console.error(" CRITICAL CAPTURE SERVER ERROR:", err.message);
        res.status(500).json({ error: err.message });
    }
});

//Receipt Retrieval Endpoint
app.get('/api/orders/receipt/:receiptToken', async (req, res) => {
    try {
        const { receiptToken } = req.params;

        if (!receiptToken) {
            return res.status(400).json({
                error: 'A receipt token is required.'
            });
        }

        const { data: order, error } = await supabaseAdmin
            .from('orders')
            .select(`
                id,
                status,
                currency,
                subtotal,
                discount_amount,
                shipping_cost,
                total,
                created_at,
                shipping_address,
                order_items (
                    product_id,
                    product_name,
                    size,
                    quantity,
                    unit_price
                )
            `)
            .eq('receipt_token', receiptToken)
            .maybeSingle();

        if (error) {
            console.error(' RECEIPT LOOKUP FAILED:', error);
            return res.status(500).json({
                error: 'Unable to retrieve the receipt.'
            });
        }

        if (!order) {
            return res.status(404).json({
                error: 'Receipt not found. Please check your receipt link.'
            });
        }

        res.json(order);
    } catch (err) {
        console.error('RECEIPT ENDPOINT ERROR:', err.message);
        res.status(500).json({
            error: 'An unexpected error occurred while loading the receipt.'
        });
    }
});
// ------------------------------------------------------------------------
// NEW INTERNAL PROXY API: Bypasses browser-level CORS errors completely
// ------------------------------------------------------------------------
app.get('${PSGC_API}/regions', async (req, res) => {
    try {
        const response = await fetch("https://buonzz.com");
        if (!response.ok) throw new Error();
        const data = await response.json();
        res.json(data);
    } catch (err) {
        res.status(502).json({ error: "Failed to stream geographic location arrays." });
    }
});

app.get('${PSGC_API}/regions/:regionId/cities', async (req, res) => {
    try {
        const { regionId } = req.params;
        const response = await fetch(`https://buonzz.com/${regionId}/cities`);
        if (!response.ok) throw new Error();
        const data = await response.json();
        res.json(data);
    } catch (err) {
    res.status(502).json({ error: "Failed to stream regional cities data maps." });
}
});

app.post('/api/auth/check-email', async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        if (!email) {
            return res.status(400).json({ error: 'Email is required.' });
        }

        const { data, error } = await supabaseAdmin.auth.admin.listUsers();
        if (error) throw error;

        const exists = (data?.users || []).some(
            (u) => String(u.email || '').trim().toLowerCase() === email
        );

        return res.json({ exists });
    } catch (err) {
        console.error('Email check failed:', err);
        return res.status(500).json({ error: 'Unable to verify email availability.' });
    }
});

app.post('/api/coupons/validate', async (req, res) => {
    const { code, email } = req.body;
    if (String(code || '').trim().toUpperCase() !== 'WELCOME20') {
        return res.status(400).json({ valid: false, message: 'Invalid coupon code.' });
    }
    if (!email || !email.trim()) {
        return res.status(400).json({ valid: false, message: 'Enter your email address first to verify first-timer eligibility.' });
    }

    const { data: priorOrders } = await supabaseAdmin
        .from('orders')
        .select('id')
        .eq('customer_email', email.trim().toLowerCase())
        .eq('payment_status', 'PAID')
        .limit(1);

    if (priorOrders && priorOrders.length > 0) {
        return res.status(409).json({
            valid: false,
            message: 'WELCOME20 is for first-time orders only and has already been used with this email.'
        });
    }

    return res.json({ valid: true, rate: 0.20, message: "Coupon 'WELCOME20' applied! (20% Off first order)" });
});
// ------------------------------------------------------------------------
// STATIC ASSETS LAYER (Kept safely at the bottommost part)
// ------------------------------------------------------------------------

app.get('/vendor/supabase.js', (req, res) => {
    res.sendFile(path.join(__dirname, 'node_modules', '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js'));
});

app.use(express.static(__dirname));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/account', (req, res) => {
    res.sendFile(path.join(__dirname, 'account.html'));
});

app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found.' });
    }
    return res.status(404).sendFile(path.join(__dirname, '404.html'));
});

app.listen(PORT, () => console.log(` Success: Server listening cleanly on active port ${PORT}`));


