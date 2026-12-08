let cartDrawer = null;
let cartCloseBtn = null;
let cartItemsContainer = null;
let cartSubtotalDisplay = null;

const generalCartTriggers = document.querySelectorAll('.cart-trigger-anchor, #cart-icon');

async function initializeExpressCartButton() {
    const loginPrompt = document.getElementById("express-login-prompt");
    const checkoutArea = document.getElementById("express-checkout-area");

    if (!loginPrompt || !checkoutArea) {
        console.warn("Express Checkout elements were not found.");
        return;
    }

    const client = window.supabaseClient;

    if (!client || !client.auth) {
        console.error("Express Checkout: window.supabaseClient is not defined. Ensure supabase-config.js loads before cart.js.");
        checkoutArea.classList.add("express-checkout-locked");
        loginPrompt.style.display = "block";
        return;
    }

    try {
        const { data, error } = await client.auth.getSession();

        if (error) throw error;

        const isLoggedIn = Boolean(data.session);

        checkoutArea.classList.toggle("express-checkout-locked", !isLoggedIn);
        loginPrompt.style.display = isLoggedIn ? "none" : "block";

        console.log("Express Checkout session:", isLoggedIn ? "logged in" : "guest");
    } catch (error) {
        console.error("Express Checkout session check failed:", error);
        checkoutArea.classList.add("express-checkout-locked");
        loginPrompt.style.display = "block";
    }
}

async function updateCartDeliveryInfo() {
    const addressEl = document.getElementById('cart-delivery-address');
    const editLink = document.getElementById('cart-edit-address-link');
    const shippingFeeEl = document.getElementById('cart-shipping-fee');

    if (!addressEl || !editLink) return;

    // Hide the edit link until we confirm the user is signed in.
    editLink.style.display = 'none';
    addressEl.textContent = 'Checking your account...';

    const client = window.supabaseClient || window.supabase;

    if (!client || !client.auth) {
        console.error('Cart: Supabase client is unavailable.');
        addressEl.textContent = 'Unable to connect to your account.';
        if (shippingFeeEl) shippingFeeEl.textContent = '₱0.00';
        return;
    }

    try {
        const { data, error } = await client.auth.getSession();

        if (error) throw error;

        const user = data.session?.user;

        // Guest view
        if (!user) {
            addressEl.textContent =
                'Sign in to view your saved delivery address.';

            if (shippingFeeEl) shippingFeeEl.textContent = '₱0.00';
            return;
        }

        // Signed-in view
        editLink.style.display = 'inline';
        const address = user.user_metadata || {};

        const addressParts = [
            address.ship_unit,
            address.ship_street,
            address.ship_brgy,
            address.ship_city_name,
            address.ship_zip
        ].filter(value => String(value || '').trim());

        if (addressParts.length === 0) {
            addressEl.textContent =
                'No saved delivery address yet. Add one to your account.';
        } else {
            addressEl.textContent = addressParts.join(', ');
        }

        // Calculate the displayed shipping fee from the saved region.
        const currentCart = getFreshCartState();
        const subtotal = currentCart.reduce(
            (sum, item) =>
                sum + Number(item.price) * Number(item.quantity),
            0
        );

        const shippingRates = {
            '130000000': 100,
            '040000000': 140,
            '030000000': 150,
            '170000000': 220,
            '010000000': 180,
            '020000000': 180,
            '050000000': 190,
            '140000000': 190,
            '060000000': 250,
            '070000000': 250,
            '080000000': 260,
            '090000000': 300,
            '100000000': 300,
            '110000000': 300,
            '120000000': 310,
            '160000000': 320,
            '150000000': 320
        };

        if (shippingFeeEl) {
            if (currentCart.length === 0) {
                shippingFeeEl.textContent = '₱0.00';
            } else if (subtotal >= 5000) {
                shippingFeeEl.textContent = 'Free';
            } else {
                const rate = shippingRates[address.ship_region_code];

                shippingFeeEl.textContent =
                    rate === undefined
                        ? 'Add delivery address'
                        : new Intl.NumberFormat('en-PH', {
                            style: 'currency',
                            currency: 'PHP'
                        }).format(rate);
            }
        }
    } catch (error) {
        console.error('Cart delivery address loading failed:', error);
        addressEl.textContent =
            'Unable to load your delivery address. Please try again.';
        if (shippingFeeEl) shippingFeeEl.textContent = '₱0.00';
    }
}

function getFreshCartState() {
    return JSON.parse(localStorage.getItem('user_shopping_cart')) || [];
}

async function loadAndInjectSharedCartMarkup() {
    try {
        const response = await fetch('/cart.html');
        if (!response.ok) throw new Error("Could not find centralized cart.html source file.");
        
        const rawHTML = await response.text();
        
        // Append layout framework right before the closing body context mark
        document.body.insertAdjacentHTML('beforeend', rawHTML);

        await initializeExpressCartButton();
        
        // Formally bind local script pointers to your new element structures
        cartDrawer = document.getElementById('side-cart-drawer');
        cartCloseBtn = document.getElementById('cart-drawer-close');
        cartItemsContainer = document.getElementById('cart-items-container');
        cartSubtotalDisplay = document.getElementById('cart-subtotal-display');

        await updateCartDeliveryInfo();

       const client = window.supabaseClient;

        if (client?.auth && !window.cartAddressAuthSubscription) {
        const { data } = client.auth.onAuthStateChange(() => {
        initializeExpressCartButton();
        updateCartDeliveryInfo();
    });

        window.cartAddressAuthSubscription = data.subscription;
        }
        
        // Wire drawer visibility close toggle action event
        if (cartCloseBtn) {
            cartCloseBtn.addEventListener('click', () => toggleCartDrawer(false));
        }

        // Force synchronous internal list render checks
        if (document.body.classList.contains('side-cart-active')) {
            renderCartDrawerContents();
        }

        // PAYPAL SMART BUTTON INTEGRATION PLACEMENT
        if (window.paypal && document.getElementById('paypal-cart-button-container')) {
            window.paypal.Buttons({
                style: {
                    layout: 'vertical',
                    color: 'gold',
                    shape: 'rect',
                    borderRadius: 30,
                    tagline: false
                },

                // 1. TRIGGERED WHEN CUSTOMER CLICKS PAYPAL BUTTON
                createOrder: async function() {
                    try {
                        const currentCart = JSON.parse(localStorage.getItem('user_shopping_cart')) || [];
                        
                        if (currentCart.length === 0) {
                            alert("Your cart is empty!");
                            return;
                        }

                        // Read the active user's saved profile data from Supabase storage cache
                        const savedProfileRaw = localStorage.getItem("supabase_user_profile");
                        console.log("Cached Supabase profile:", savedProfileRaw);
                        
                        let activeUserRegionCode = "";
                        let shippingAddressPayload = null;

                        const client = window.supabaseClient;
                        if (client?.auth) {
                        const { data: { session } } = await client.auth.getSession();
                        const profile = session?.user?.user_metadata;

                        if (profile) {
                        activeUserRegionCode = profile.ship_region_code || "";
                        shippingAddressPayload = {
                        full_name: [profile.first_name, profile.last_name].filter(Boolean).join(' ') || "Valued Customer",
                        address_line_1: [profile.ship_unit, profile.ship_street].filter(Boolean).join(' ') || "",
                        address_line_2: profile.ship_brgy ? 'Brgy. ' + profile.ship_brgy : '',
                        admin_area_2: profile.ship_city_name || "",
                        admin_area_1: profile.ship_region_name || profile.ship_city_name || "",
                        postal_code: profile.ship_zip || "",
                        country_code: 'PH'
                        };
                        }
                    }

                        // Transmit the authenticated payload straight to your secure Node backend
                        console.log("Cart shipping region:", activeUserRegionCode);
                        const response = await fetch('/api/orders', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ 
                                cartItems: currentCart, 
                                regionCode: activeUserRegionCode,
                                shipping: shippingAddressPayload
                            })
                        });
                        

        
        const orderData = await response.json();
        
        if (orderData.id) {
            return orderData.id;
        } else {
            throw new Error(orderData.error || 'Failed to initialize sandbox order.');
        }
    } catch (err) {
        console.error("Order Creation Logic Error:", err);
        alert(`Checkout failed: ${err.message}`);
        throw err;
    }
},

   // 2. TRIGGERED WHEN CUSTOMER APPROVES PAYMENT
                onApprove: async function(data, actions) {
                    try {
                        // Trims network stream payload straight to backend capture
                        const response = await fetch(`/api/orders/${data.orderID}/capture`, { method: 'POST' });
                        const captureData = await response.json();

                        if ( !response.ok || captureData.status !== 'COMPLETED' || !captureData.receiptToken) {
                        throw new Error(captureData.error || 'Payment or receipt confirmation could not be verified.');
                        }

                        localStorage.removeItem('user_shopping_cart');
                        updateGlobalCartBadges();
                        renderCartDrawerContents();
                        toggleCartDrawer(false);

                        if (typeof window.showReceiptModal === 'function') {
                            window.showReceiptModal(captureData.receiptToken);
                        } else {
                            window.location.href = '/success.html?receipt=' + encodeURIComponent(captureData.receiptToken);
                        }

                    } catch (err) {
                        alert("Error capturing payment execution: " + err.message);
                    }
                }
            }).render('#paypal-cart-button-container');
        }

    } catch (error) {
        console.error("Layout engine error mounting centralized cart template snippet:", error);
    }
}


// 1. OPEN / CLOSE SLIDE MECHANICS
function toggleCartDrawer(openState) {
    if (openState) {
        document.body.classList.add('side-cart-active');
        if (cartDrawer) {
            cartDrawer.style.right = "0px"; // Slides panel into active view smoothly
        }
        renderCartDrawerContents();
    } else {
        document.body.classList.remove('side-cart-active');
        if (cartDrawer) {
            cartDrawer.style.right = "-400px"; // Slides panel back hidden offscreen
        }
    }
}

generalCartTriggers.forEach(trigger => {
    trigger.addEventListener('click', (e) => {
        e.preventDefault();
        toggleCartDrawer(true);
    });
});

// 2. DATA PROCESSING INTERACTION METHOD ACTIONS
function addItemToCart(productId, size, quantity = 1) {
    const matchedProduct = products.find(p => p.id === productId);
    if (!matchedProduct) return;

    const specificSizeObj = matchedProduct.sizes.find(s => s.size.toString() === size.toString());

    const activeSurcharge = specificSizeObj ? Number(specificSizeObj.surcharge) : 0;

    let currentCart = getFreshCartState();
    const existingIndex = currentCart.findIndex(item => item.id === productId && item.size === size);

    if (existingIndex > -1) {
        currentCart[existingIndex].quantity += quantity;
    } else {
        const productImage = (matchedProduct.gallery && matchedProduct.gallery.length > 0) 
            ? matchedProduct.gallery[0].main 
            : 'assets/placeholder.webp';

        currentCart.push({
            id: productId,
            name: matchedProduct.name,
            price: matchedProduct.price,
            size: size,
            surcharge: activeSurcharge,
            image: productImage,
            quantity: quantity
        });
    }

    localStorage.setItem('user_shopping_cart', JSON.stringify(currentCart));
    updateGlobalCartBadges(); 
    toggleCartDrawer(true);
}

// 3. INTERNAL DATA PRINTER ROW LOOP HANDLER (Your dynamic loop preserved!)
async function renderCartDrawerContents() {
    if (!cartItemsContainer) return;
    cartItemsContainer.innerHTML = '';
    let runningSubtotal = 0;

    const currentCart = getFreshCartState();

    if (currentCart.length === 0) {
        cartItemsContainer.innerHTML = '<div class="empty-cart-msg" style="text-align:center; padding:40px; color:#888;">Your cart is empty.</div>';
        if (cartSubtotalDisplay) cartSubtotalDisplay.textContent = '₱0.00';
        await updateCartDeliveryInfo();
        updateCartGrandTotal();
        return;
    }

    currentCart.forEach((item, index) => {
        // Fixed parentheses so missing surcharge never turns price into ₱0.00
        const itemCostTotal = (Number(item.price) + Number(item.surcharge || 0)) * Number(item.quantity);
        runningSubtotal += itemCostTotal;

        const formattedPrice = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(itemCostTotal);

        const itemHTML = `
            <div class="cart-item-row" style="display:flex; gap:12px; margin-bottom:15px; border-bottom:1px solid #f5f5f5; padding-bottom:15px; position: relative;">
                <img src="${item.image}" alt="${item.name}" style="width:60px; height:60px; object-fit:cover; border-radius:4px;">
                <div class="cart-item-details" style="flex-grow:1; padding-right: 25px;">
                    <h5 style="margin:0 0 4px; font-size:0.9rem; padding-right: 15px;">${item.name}</h5>
                    <p style="margin:0 0 6px; font-size:0.8rem; color:#666;">Size: US ${item.size}</p>
                    <div class="cart-qty-control" style="display:flex; align-items:center; gap:8px;">
                        <button onclick="modifyCartQty(${index}, -1)" style="padding:2px 6px; cursor:pointer;">-</button>
                        <span style="font-size:0.85rem; font-weight:bold;">${item.quantity}</span>
                        <button onclick="modifyCartQty(${index}, 1)" style="padding:2px 6px; cursor:pointer;">+</button>
                        <span style="margin-left:auto; font-size:0.85rem; font-weight:bold;">${formattedPrice}</span>
                    </div>
                </div>
                <button onclick="deleteCartItem(${index})" class="cart-item-delete-btn" aria-label="Delete item" style="position: absolute; top: 0; right: 0; background: none; border: none; color: #cc0000; font-size: 1.2rem; cursor: pointer; padding: 2px 5px; font-weight: bold; line-height: 1;">
                    &times;
                </button>
            </div>`;
        
        cartItemsContainer.insertAdjacentHTML('beforeend', itemHTML);
    });

    if (cartSubtotalDisplay) {
        cartSubtotalDisplay.textContent = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(runningSubtotal);
    }

    // Recalculate shipping FIRST, then calculate the Grand Total
    await updateCartDeliveryInfo();
    updateCartGrandTotal();
}

// Add GrandTotal on summary
function updateCartGrandTotal() {
    const subtotalEl = document.getElementById('cart-subtotal-display');
    const shippingFeeEl = document.getElementById('cart-shipping-fee');
    const grandTotalEl = document.getElementById('cart-grand-total-display');

    if (!subtotalEl || !shippingFeeEl || !grandTotalEl) return;

    const subtotal = Number(subtotalEl.textContent.replace(/[₱,\s]/g, ''));
    const shippingText = shippingFeeEl.textContent.trim();

    // Included bare '₱' so empty/guest carts don't calculate a fake ₱0 shipping total
    if (
        !Number.isFinite(subtotal) ||
        shippingText === '' ||
        shippingText === '₱0.00' ||
        shippingText === '—' ||
        shippingText === '???' ||
        shippingText === 'Add delivery address'
    ) {
        grandTotalEl.textContent = '—';
        return;
    }

    let shippingFee = 0;

    if (shippingText.toLowerCase() !== 'free') {
        shippingFee = Number(shippingText.replace(/[₱,\s]/g, ''));
        if (!Number.isFinite(shippingFee)) {
            grandTotalEl.textContent = '—';
            return;
        }
    }

    const grandTotal = subtotal + shippingFee;

    grandTotalEl.textContent = new Intl.NumberFormat('en-PH', {
        style: 'currency',
        currency: 'PHP'
    }).format(grandTotal);
}

// 4. COUNTER BADGE SYNCHRONIZATION
function updateGlobalCartBadges() {
    const activeCart = getFreshCartState();
    const totalCount = activeCart.reduce((sum, item) => sum + item.quantity, 0);
    
    const counterElements = document.querySelectorAll('.cart-counter');
    counterElements.forEach(el => {
        el.textContent = totalCount;
        el.style.display = 'inline-block'; 
    });
}

// 5. GLOBAL DELEGATES
window.modifyCartQty = function(index, delta) {
    let currentCart = getFreshCartState();
    currentCart[index].quantity += delta;
    
    if (currentCart[index].quantity <= 0) {
        currentCart.splice(index, 1);
    }
    
    localStorage.setItem('user_shopping_cart', JSON.stringify(currentCart));
    updateGlobalCartBadges(); 
    renderCartDrawerContents();
};

window.deleteCartItem = function(index) {
    let currentCart = getFreshCartState();
    currentCart.splice(index, 1); 
    
    localStorage.setItem('user_shopping_cart', JSON.stringify(currentCart)); 
    updateGlobalCartBadges();
    renderCartDrawerContents();
    
    if (typeof renderCheckoutOrderSummary === 'function') {
        renderCheckoutOrderSummary();
    }
};

window.addItemToCart = addItemToCart;
window.updateGlobalCartBadges = updateGlobalCartBadges;
window.renderCartDrawerContents = renderCartDrawerContents;
window.toggleCartDrawer = toggleCartDrawer;

// Run dynamic asset injection procedures when document structures register interactive phase state ready status flags
document.addEventListener('DOMContentLoaded', () => {
    loadAndInjectSharedCartMarkup();
    updateGlobalCartBadges();
});

