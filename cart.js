let cartDrawer = null;
let cartCloseBtn = null;
let cartItemsContainer = null;
let cartSubtotalDisplay = null;
let activeCartUserId = null;

const generalCartTriggers = document.querySelectorAll('.cart-trigger-anchor, #cart-icon');

// ==========================================================================
// 1. USER-SCOPED STORAGE MANAGER (Unique per customer, persists across logins)
// ==========================================================================
function getUserStorageKey(featurePrefix) {
    return activeCartUserId
        ? `${featurePrefix}_${activeCartUserId}`
        : `${featurePrefix}_guest`;
}

function getFreshCartState() {
    try {
        return JSON.parse(localStorage.getItem(getUserStorageKey('user_shopping_cart'))) || [];
    } catch {
        return [];
    }
}

function saveFreshCartState(cartItems) {
    localStorage.setItem(getUserStorageKey('user_shopping_cart'), JSON.stringify(cartItems));
}

function clearCurrentUserCart() {
    localStorage.removeItem(getUserStorageKey('user_shopping_cart'));
}

function mergeGuestCartIntoUserCart(userId) {
    if (!userId) return;
    const guestKey = 'user_shopping_cart_guest';
    const userKey = `user_shopping_cart_${userId}`;

    let guestCart = [];
    try {
        guestCart = JSON.parse(localStorage.getItem(guestKey) || '[]');
    } catch {
        guestCart = [];
    }

    if (guestCart.length === 0) return;

    let userCart = [];
    try {
        userCart = JSON.parse(localStorage.getItem(userKey) || '[]');
    } catch {
        userCart = [];
    }

    guestCart.forEach(guestItem => {
        const existing = userCart.find(
            item => item.id === guestItem.id && String(item.size) === String(guestItem.size)
        );
        if (existing) {
            existing.quantity = Number(existing.quantity) + Number(guestItem.quantity);
        } else {
            userCart.push(guestItem);
        }
    });

    localStorage.setItem(userKey, JSON.stringify(userCart));
    localStorage.removeItem(guestKey);
}

// ==========================================================================
// 2. EXPRESS CHECKOUT & DELIVERY ADDRESS DISPLAY
// ==========================================================================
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

    editLink.style.display = 'none';
    addressEl.textContent = 'Checking your account...';

    const client = window.supabaseClient;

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
            addressEl.textContent = 'Sign in to view your saved delivery address.';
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
            addressEl.textContent = 'No saved delivery address yet. Add one to your account.';
        } else {
            addressEl.textContent = addressParts.join(', ');
        }

        const currentCart = getFreshCartState();
        const subtotal = currentCart.reduce(
            (sum, item) =>
                sum + (Number(item.price) + Number(item.surcharge || 0)) * Number(item.quantity),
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
        addressEl.textContent = 'Unable to load your delivery address. Please try again.';
        if (shippingFeeEl) shippingFeeEl.textContent = '₱0.00';
    }
}

// ==========================================================================
// 3. SHARED CART MARKUP INJECTION & PAYPAL EXPRESS BUTTONS
// ==========================================================================
async function loadAndInjectSharedCartMarkup() {
    try {
        // Remove legacy un-scoped keys so old shared data never leaks
        localStorage.removeItem('user_shopping_cart');
        localStorage.removeItem('supabase_user_profile');

        const client = window.supabaseClient;
        if (client?.auth) {
            const { data: { session } } = await client.auth.getSession();
            activeCartUserId = session?.user?.id || null;
        }

        const response = await fetch('/cart.html');
        if (!response.ok) throw new Error("Could not find centralized cart.html source file.");

        const rawHTML = await response.text();
        document.body.insertAdjacentHTML('beforeend', rawHTML);

        cartDrawer = document.getElementById('side-cart-drawer');
        cartCloseBtn = document.getElementById('cart-drawer-close');
        cartItemsContainer = document.getElementById('cart-items-container');
        cartSubtotalDisplay = document.getElementById('cart-subtotal-display');

        updateGlobalCartBadges();
        await initializeExpressCartButton();
        await updateCartDeliveryInfo();

        if (client?.auth && !window.cartAddressAuthSubscription) {
            const { data } = client.auth.onAuthStateChange((event, currentSession) => {
                const newUserId = currentSession?.user?.id || null;

                if (event === 'SIGNED_IN' && newUserId) {
                    mergeGuestCartIntoUserCart(newUserId);
                }

                activeCartUserId = newUserId;

                initializeExpressCartButton();
                updateCartDeliveryInfo();
                updateGlobalCartBadges();
                renderCartDrawerContents();

                if (typeof renderCheckoutOrderSummary === 'function') {
                    renderCheckoutOrderSummary();
                }
            });

            window.cartAddressAuthSubscription = data.subscription;
        }

        if (cartCloseBtn) {
            cartCloseBtn.addEventListener('click', () => toggleCartDrawer(false));
        }

        if (document.body.classList.contains('side-cart-active')) {
            renderCartDrawerContents();
        }

        // PAYPAL EXPRESS CHECKOUT BUTTONS
        if (window.paypal && document.getElementById('paypal-cart-button-container')) {
            window.paypal.Buttons({
                style: {
                    layout: 'vertical',
                    color: 'gold',
                    shape: 'rect',
                    borderRadius: 30,
                    tagline: false
                },

                createOrder: async function () {
                    try {
                        const currentCart = getFreshCartState();

                        if (currentCart.length === 0) {
                            alert("Your cart is empty!");
                            return;
                        }

                        let activeUserRegionCode = "";
                        let shippingAddressPayload = null;
                        let activeUserId = null;
                        let activeUserEmail = "";

                        const activeClient = window.supabaseClient;
                        if (activeClient?.auth) {
                            const { data: { session } } = await activeClient.auth.getSession();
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

                        const orderResponse = await fetch('/api/orders', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                cartItems: currentCart,
                                userId: activeUserId,
                                customerEmail: activeUserEmail,
                                regionCode: activeUserRegionCode,
                                shipping: shippingAddressPayload
                            })
                        });

                        const orderData = await orderResponse.json();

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

                onApprove: async function (data) {
                    try {
                        const captureResponse = await fetch(`/api/orders/${data.orderID}/capture`, { method: 'POST' });
                        const captureData = await captureResponse.json();

                        if (
                            !captureResponse.ok ||
                            captureData.status !== 'COMPLETED' ||
                            !captureData.receiptToken
                        ) {
                            throw new Error(
                                captureData.error ||
                                'Payment or receipt confirmation could not be verified.'
                            );
                        }

                        clearCurrentUserCart();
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

// ==========================================================================
// 4. OPEN / CLOSE SLIDE MECHANICS & ITEM ACTIONS
// ==========================================================================
function toggleCartDrawer(openState) {
    if (openState) {
        document.body.classList.add('side-cart-active');
        if (cartDrawer) {
            cartDrawer.style.right = "0px";
        }
        renderCartDrawerContents();
    } else {
        document.body.classList.remove('side-cart-active');
        if (cartDrawer) {
            cartDrawer.style.right = "-400px";
        }
    }
}

generalCartTriggers.forEach(trigger => {
    trigger.addEventListener('click', (e) => {
        e.preventDefault();
        toggleCartDrawer(true);
    });
});

function addItemToCart(productId, size, quantity = 1) {
    const matchedProduct = products.find(p => p.id === productId);
    if (!matchedProduct) return;

    const specificSizeObj = matchedProduct.sizes.find(s => s.size.toString() === size.toString());
    const activeSurcharge = specificSizeObj ? Number(specificSizeObj.surcharge) : 0;

    const currentCart = getFreshCartState();
    const existingIndex = currentCart.findIndex(item => item.id === productId && String(item.size) === String(size));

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

    saveFreshCartState(currentCart);
    updateGlobalCartBadges();
    toggleCartDrawer(true);
}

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
        const itemCostTotal = (Number(item.price) + Number(item.surcharge || 0)) * Number(item.quantity);
        runningSubtotal += itemCostTotal;

        const formattedPrice = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(itemCostTotal);

        const itemHTML = [
            '<div class="cart-item-row" style="display:flex; gap:12px; margin-bottom:15px; border-bottom:1px solid #f5f5f5; padding-bottom:15px; position: relative;">',
            `<img src="${item.image}" alt="${item.name}" style="width:60px; height:60px; object-fit:cover; border-radius:4px;">`,
            '<div class="cart-item-details" style="flex-grow:1; padding-right: 25px;">',
            `<h5 style="margin:0 0 4px; font-size:0.9rem; padding-right: 15px;">${item.name}</h5>`,
            `<p style="margin:0 0 6px; font-size:0.8rem; color:#666;">Size: US ${item.size}</p>`,
            '<div class="cart-qty-control" style="display:flex; align-items:center; gap:8px;">',
            `<button onclick="modifyCartQty(${index}, -1)" style="padding:2px 6px; cursor:pointer;">-</button>`,
            `<span style="font-size:0.85rem; font-weight:bold;">${item.quantity}</span>`,
            `<button onclick="modifyCartQty(${index}, 1)" style="padding:2px 6px; cursor:pointer;">+</button>`,
            `<span style="margin-left:auto; font-size:0.85rem; font-weight:bold;">${formattedPrice}</span>`,
            '</div>',
            '</div>',
            `<button onclick="deleteCartItem(${index})" class="cart-item-delete-btn" aria-label="Delete item" style="position: absolute; top: 0; right: 0; background: none; border: none; color: #cc0000; font-size: 1.2rem; cursor: pointer; padding: 2px 5px; font-weight: bold; line-height: 1;">&times;</button>`,
            '</div>'
        ].join('');

        cartItemsContainer.insertAdjacentHTML('beforeend', itemHTML);
    });

    if (cartSubtotalDisplay) {
        cartSubtotalDisplay.textContent = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(runningSubtotal);
    }

    await updateCartDeliveryInfo();
    updateCartGrandTotal();
}

function updateCartGrandTotal() {
    const subtotalEl = document.getElementById('cart-subtotal-display');
    const shippingFeeEl = document.getElementById('cart-shipping-fee');
    const grandTotalEl = document.getElementById('cart-grand-total-display');

    if (!subtotalEl || !shippingFeeEl || !grandTotalEl) return;

    const subtotal = Number(subtotalEl.textContent.replace(/[₱,\s]/g, ''));
    const shippingText = shippingFeeEl.textContent.trim();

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

// ==========================================================================
// 5. COUNTER BADGE SYNCHRONIZATION & GLOBAL DELEGATES
// ==========================================================================
    function updateGlobalCartBadges() {
        const activeCart = getFreshCartState();
        const totalCount = activeCart.reduce((sum, item) => sum + Number(item.quantity), 0);
        const counterElements = document.querySelectorAll('.cart-counter');
            counterElements.forEach(el => {
                                    el.textContent = totalCount;
                                    el.style.display = 'inline-block';
            });
        }

        window.modifyCartQty = function (index, delta) {
        const currentCart = getFreshCartState();
            if (!currentCart[index]) return;
                currentCart[index].quantity += delta;
            if (currentCart[index].quantity <= 0) {
                currentCart.splice(index, 1);
            }

            saveFreshCartState(currentCart);
            updateGlobalCartBadges();
            renderCartDrawerContents();
            if (typeof renderCheckoutOrderSummary === 'function') {
            renderCheckoutOrderSummary();
            }
        };
        
        window.deleteCartItem = function (index) {
        const currentCart = getFreshCartState();
            currentCart.splice(index, 1);
            saveFreshCartState(currentCart);
            updateGlobalCartBadges();
            renderCartDrawerContents();

            if (typeof renderCheckoutOrderSummary === 'function') {
            renderCheckoutOrderSummary();
            }
        };

        window.getFreshCartState = getFreshCartState;
        window.saveFreshCartState = saveFreshCartState;
        window.clearCurrentUserCart = clearCurrentUserCart;
        window.getUserStorageKey = getUserStorageKey;
        window.addItemToCart = addItemToCart;
        window.updateGlobalCartBadges = updateGlobalCartBadges;
        window.renderCartDrawerContents = renderCartDrawerContents;
        window.toggleCartDrawer = toggleCartDrawer;

        document.addEventListener('DOMContentLoaded', () => {
        loadAndInjectSharedCartMarkup();
        updateGlobalCartBadges();
        });