// ==========================================================================
// CENTRALIZED FRONT-END CHECKOUT SYSTEM INTERACTION ENGINE
// ==========================================================================

let activeCouponRate = 0; 
let selectedDistanceRate = 0; 
let isUserDataValidated = false; // Master memory gate lock
let paypalActionsRef = null; // Stores PayPal SDK operational tokens internally

// FIXED: Explicitly set the base endpoint string
const PSGC_API = "https://psgc.gitlab.io/api";
const pesoFormatter = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

// ==========================================================================
//  MAIN APPLICATION BOOT SYSTEM
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
    // 1. Fire up dynamic location downloads
    initializeRegions();
    
    // 2. Wire up functional event structures
    initializeAddressMirrorEvents();
    initializeCouponInteraction();
    initializeAccountOptInToggle(); 
    initializeExplicitFormSubmission();
    renderCheckoutOrderSummary();
    autofillCheckoutFromSupabase();

});

// ---------------------------------------------------------
// A. FIXED: Uses the absolute PSGC_API path cleanly
// ---------------------------------------------------------
async function initializeRegions() {
    const shipRegion = document.getElementById("ship-region");
    const billRegion = document.getElementById("bill-region");

    try {
        // Fixed path reference to hit psgc.gitlab.io directly
        const response = await fetch(`${PSGC_API}/regions/`);
        if (!response.ok) throw new Error(`PSGC region request failed: ${response.status}`);

        const regions = await response.json();
        regions.sort((a, b) => a.name.localeCompare(b.name));

        let optionsHTML = '<option value="">-- Select Region --</option>';
        regions.forEach(region => {
            optionsHTML += `<option value="${region.code}">${region.name}</option>`;
        });

        if (shipRegion) shipRegion.innerHTML = optionsHTML;
        if (billRegion) billRegion.innerHTML = optionsHTML;

    } catch (error) {
        console.error("Geographic Fetch Error:", error);
        const failHTML = '<option value="">Failed to load regions</option>';
        if (shipRegion) shipRegion.innerHTML = failHTML;
        if (billRegion) billRegion.innerHTML = failHTML;
    }
}

// ---------------------------------------------------------
// B. FIXED: Pulls region codes directly from endpoint parameters
// ---------------------------------------------------------
async function handleRegionChange(regionSelectElement, citySelectElement) {
    const selectedRegionCode = regionSelectElement.value;

    citySelectElement.innerHTML = '<option value="">Loading cities / municipalities...</option>';
    citySelectElement.disabled = true;

    if (!selectedRegionCode) {
        citySelectElement.innerHTML = '<option value="">Select Region First</option>';
        return;
    }

    try {
        // Fixed absolute template literal path routing
        const apiUrl = `${PSGC_API}/regions/${selectedRegionCode}/cities-municipalities/`;
        const response = await fetch(apiUrl);
        if (!response.ok) throw new Error(`PSGC city request failed: ${response.status}`);

        const localities = await response.json();
        localities.sort((a, b) => a.name.localeCompare(b.name));

        let cityOptions = '<option value="">-- Select City / Municipality --</option>';
        localities.forEach(locality => {
            cityOptions += `<option value="${locality.code}">${locality.name}</option>`;
        });

        citySelectElement.innerHTML = cityOptions;
        citySelectElement.disabled = false;

    } catch (error) {
        console.error("City Fetch Error:", error);
        citySelectElement.innerHTML = '<option value="">Failed to load cities</option>';
        citySelectElement.disabled = true;
    }
}

function initializeAddressMirrorEvents() {
    const shipRegion = document.getElementById('ship-region');
    const shipCity = document.getElementById('ship-city');

    if (shipRegion && shipCity) {
        shipRegion.addEventListener('change', async () => {
            await handleRegionChange(shipRegion, shipCity);
        });
    }
}

async function autofillCheckoutFromSupabase() {
    const client = window.supabaseClient;

    if (!client?.auth) {
        console.error("Supabase client is not available on checkout.");
        return;
    }

    const editControl = document.getElementById("checkout-profile-edit-control");
    const editCheckbox = document.getElementById("checkout-edit-details");
    const status = document.getElementById("checkout-profile-status");

    const fieldIds = [
        "reg-full-name",
        "reg-email",
        "reg-phone",
        "ship-unit",
        "ship-street",
        "ship-brgy",
        "ship-zip",
        "ship-region",
        "ship-city"
    ];

    const fields = fieldIds
        .map(id => document.getElementById(id))
        .filter(Boolean);

    function setFieldsLocked(locked) {
        fields.forEach(field => {
            if (field.tagName === "SELECT") {
                field.disabled = locked;
            } else {
                field.readOnly = locked;
            }
        });
    }

    async function waitForOption(select, value, timeout = 8000) {
        if (!select || !value) return false;

        const target = String(value);
        const start = Date.now();

        while (Date.now() - start < timeout) {
            const found = Array.from(select.options).some(
                option => option.value === target
            );
            if (found) return true;
            await new Promise(resolve => setTimeout(resolve, 100));
        }

        return false;
    }

    try {
        const { data, error } = await client.auth.getSession();
        if (error) throw error;

        const user = data.session?.user;

        // Guest flow: keep form unlocked
        if (!user) {
            if (editControl) editControl.style.display = "none";
            setFieldsLocked(false);
            isUserDataValidated = false;
            togglePayPalButtonContainerState(false);
            return;
        }

        // Logged-in flow: immediately lock & grey out fields on initial page load
        if (editControl) editControl.style.display = "block";
        if (editCheckbox) editCheckbox.checked = false;
        setFieldsLocked(true);

        const profile = user.user_metadata || {};

        const setValue = (id, value) => {
            const field = document.getElementById(id);
            if (field && value != null && String(value).trim()) {
                field.value = String(value).trim();
            }
        };

        setValue(
            "reg-full-name",
            [profile.first_name, profile.last_name].filter(Boolean).join(" ")
        );
        setValue("reg-email", user.email);
        setValue("reg-phone", profile.phone || profile.phone_number);

        setValue("ship-unit", profile.ship_unit);
        setValue("ship-street", profile.ship_street);
        setValue("ship-brgy", profile.ship_brgy);
        setValue("ship-zip", profile.ship_zip);

        const regionSelect = document.getElementById("ship-region");
        const citySelect = document.getElementById("ship-city");
        let locationLoaded = false;

        if (regionSelect && citySelect && profile.ship_region_code && profile.ship_city_code) {
            const regionExists = await waitForOption(regionSelect, profile.ship_region_code);

            if (regionExists) {
                regionSelect.value = String(profile.ship_region_code);
                await handleRegionChange(regionSelect, citySelect);

                const cityExists = await waitForOption(citySelect, profile.ship_city_code);
                if (cityExists) {
                    citySelect.value = String(profile.ship_city_code);
                    locationLoaded = true;
                }
            }
        }

        // ship-unit is optional so a house address without a unit number still locks cleanly
        const requiredIds = [
            "reg-full-name",
            "reg-email",
            "reg-phone",
            "ship-street",
            "ship-brgy",
            "ship-zip"
        ];

        const missingFields = requiredIds.filter(id => {
            const field = document.getElementById(id);
            return !field || !field.value.trim();
        });

        if (!locationLoaded) {
            missingFields.push("ship-region / ship-city");
        }

        const profileComplete = missingFields.length === 0;

        if (profileComplete) {
            setFieldsLocked(true);
            isUserDataValidated = true;

            if (status) {
                status.textContent =
                    "Saved details loaded. You can proceed to payment or select Edit to make changes.";
            }

            renderCheckoutOrderSummary();
            togglePayPalButtonContainerState(true);
            initializePayPalIntegration();
        } else {
            setFieldsLocked(false);
            isUserDataValidated = false;

            if (status) {
                status.textContent =
                    "Some saved details are missing. Complete the form and submit it to unlock payment.";
            }

            togglePayPalButtonContainerState(false);
            console.warn("Checkout profile incomplete:", missingFields);
        }

        // Toggle edit mode & retract payment buttons while editing
        if (editCheckbox) {
            editCheckbox.onchange = () => {
                const editing = editCheckbox.checked;
                setFieldsLocked(!editing);

                if (editing && regionSelect && !regionSelect.value && citySelect) {
                    citySelect.disabled = true;
                }

                isUserDataValidated = false;
                if (paypalActionsRef) paypalActionsRef.disable();
                togglePayPalButtonContainerState(false);

                if (status) {
                    status.textContent = editing
                        ? "Edit your details, then submit the form to verify them before payment."
                        : "Click the checkbox above if you want to edit your details.";
                }

                renderCheckoutOrderSummary();
            };
        }
    } catch (error) {
        console.error("Unable to autofill checkout profile:", error);
        setFieldsLocked(false);
        isUserDataValidated = false;
        togglePayPalButtonContainerState(false);
    }
}


// 2. PROMO CODE INTERACTION
function initializeCouponInteraction() {
    const btn = document.getElementById('apply-coupon-btn');
    const input = document.getElementById('coupon-code-input');
    const feedback = document.getElementById('coupon-feedback-message');

    if (!btn || !input) return;

    btn.addEventListener('click', async () => {
        const currentCart = typeof getFreshCartState === 'function' ? getFreshCartState() : [];

        if (currentCart.length === 0) {
            activeCouponRate = 0;
            input.value = '';
            if (feedback) {
                feedback.textContent = 'Add items to your cart before applying a coupon.';
                feedback.style.color = '#e74c3c';
            }
            renderCheckoutOrderSummary();
            return;
        }

        const code = input.value.trim().toUpperCase();
        if (code === '') {
            activeCouponRate = 0;
            if (feedback) feedback.textContent = '';
            renderCheckoutOrderSummary();
            return;
        }

        // Require the user to be signed in before applying a first-timer coupon
        const client = window.supabaseClient;
        const { data: { session } } = client?.auth ? await client.auth.getSession() : { data: { session: null } };

        if (!session?.user?.email) {
            activeCouponRate = 0;
            if (feedback) {
                feedback.innerHTML = 'First-timer promo codes are for registered members. <a href="account.html" style="text-decoration:underline; font-weight:600;">Sign in to your account</a> to use WELCOME20.';
                feedback.style.color = '#d35400';
            }
            renderCheckoutOrderSummary();
            return;
        }

        const email = session.user.email.trim();

        if (feedback) {
            feedback.textContent = 'Checking coupon eligibility...';
            feedback.style.color = '#555';
        }

        try {
            const res = await fetch('/api/coupons/validate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ code, email })
            });
            const data = await res.json();

            if (res.ok && data.valid) {
                activeCouponRate = data.rate || 0.20;
                input.value = '';
                if (feedback) {
                    feedback.textContent = data.message;
                    feedback.style.color = '#2ecc71';
                }
            } else {
                activeCouponRate = 0;
                if (feedback) {
                    feedback.textContent = data.message || 'Coupon cannot be applied.';
                    feedback.style.color = '#e74c3c';
                }
            }
        } catch (err) {
            activeCouponRate = 0;
            if (feedback) {
                feedback.textContent = 'Unable to verify coupon right now.';
                feedback.style.color = '#e74c3c';
            }
        }

        renderCheckoutOrderSummary();
    });
}


// 3. CHECKOUT QUANTITY MODIFIERS
window.modifyCheckoutQty = function(index, delta) {
    let currentCart = typeof getFreshCartState === 'function' ? getFreshCartState() : [];
    if (currentCart.length === 0) return;

    currentCart[index].quantity += delta;
    if (currentCart[index].quantity <= 0) {
        currentCart.splice(index, 1);
    }

    if (typeof saveFreshCartState === 'function') {
    saveFreshCartState(currentCart);
}
    
    if (typeof updateGlobalCartBadges === 'function') updateGlobalCartBadges();
    if (typeof renderCartDrawerContents === 'function') renderCartDrawerContents();
    
    renderCheckoutOrderSummary();
};

// ---------------------------------------------------------
// 4. GRANULAR GEOGRAPHIC SHIPPING PROCESSOR LOOKUP
// ---------------------------------------------------------
function computeGeographicShippingRate(runningSubtotal = 0) {
    const selectedRegionCode = document.getElementById("ship-region")?.value || "";

    // If the form isn't validated yet or no region is selected, hide the calculations
    if (!isUserDataValidated || selectedRegionCode === "") {
        return { rate: 0, text: "Submit account details to calculate...", minFree: 5000 };
    }

    const freeShippingThreshold = 5000;
    const shippingRates = {
        "130000000": { rate: 100, name: "National Capital Region" },
        "040000000": { rate: 140, name: "Region IV-A CALABARZON" },
        "030000000": { rate: 150, name: "Region III Central Luzon" },
        "170000000": { rate: 220, name: "MIMAROPA Region" },
        "010000000": { rate: 180, name: "Region I Ilocos" },
        "020000000": { rate: 180, name: "Region II Cagayan Valley" },
        "050000000": { rate: 190, name: "Region V Bicol" },
        "140000000": { rate: 190, name: "Cordillera Administrative Region" },
        "060000000": { rate: 250, name: "Region VI Western Visayas" },
        "070000000": { rate: 250, name: "Region VII Central Visayas" },
        "080000000": { rate: 260, name: "Region VIII Eastern Visayas" },
        "090000000": { rate: 300, name: "Region IX Zamboanga Peninsula" },
        "100000000": { rate: 300, name: "Region X Northern Mindanao" },
        "110000000": { rate: 300, name: "Region XI Davao Region" },
        "120000000": { rate: 310, name: "Region XII SOCCSKSARGEN" },
        "160000000": { rate: 320, name: "Region XIII Caraga" },
        "150000000": { rate: 320, name: "BARMM Muslim Mindanao" }
    };

    const targetConfig = shippingRates[selectedRegionCode];

    // If an unknown region is passed, fall back cleanly to standard flat rate rules
    if (!targetConfig) {
        return { rate: 200, text: "₱200.00 (Standard Regional Flat Rate)", minFree: freeShippingThreshold };
    }

    const qualifiesForFreeShipping = runningSubtotal >= freeShippingThreshold;
    const finalRate = qualifiesForFreeShipping ? 0 : targetConfig.rate;
    const displayText = qualifiesForFreeShipping 
        ? `Free Shipping (Passed ₱${freeShippingThreshold})` 
        : `₱${targetConfig.rate}.00 (${targetConfig.name})`;

    return { rate: finalRate, text: displayText, minFree: freeShippingThreshold };
}

// ---------------------------------------------------------
// 5. MASTER RENDERING GENERATOR
// ---------------------------------------------------------
function renderCheckoutOrderSummary() {
  const targetSummaryContainer = document.getElementById('checkout-items-list');
  const subtotalEl = document.getElementById('checkout-subtotal');
  const discountWrapper = document.getElementById('coupon-discount-wrapper');
  const discountEl = document.getElementById('checkout-discount');
  const shippingEl = document.getElementById('checkout-shipping');
  const grandTotalEl = document.getElementById('checkout-grand-total');

  if (!targetSummaryContainer) return;

  const currentCart = typeof getFreshCartState === 'function' ? getFreshCartState() : [];
  targetSummaryContainer.innerHTML = '';
  let runningSubtotal = 0;

  if (currentCart.length === 0) {
    targetSummaryContainer.innerHTML = 'Your checkout queue is empty. Return to Store';
    if (subtotalEl) subtotalEl.textContent = '₱0.00';
    if (shippingEl) shippingEl.textContent = '₱0.00';
    if (grandTotalEl) grandTotalEl.textContent = '₱0.00';
    return;
  }


currentCart.forEach((item, index) => {
    const itemCostTotal = (Number(item.price) + Number(item.surcharge || 0)) * Number(item.quantity);
    runningSubtotal += itemCostTotal;

    const formattedPrice = pesoFormatter.format(itemCostTotal);

    // Escape product data before inserting it into HTML.
    const escapeHTML = (value) =>
        String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[char]));
            const itemHTML = `
        <div class="checkout-item-row"
             style="display:flex; align-items:center; gap:12px;
                    padding:12px 0; border-bottom:1px solid #eee;
                    position:relative;">

            <img
                src="${escapeHTML(item.image)}"
                alt="${escapeHTML(item.name)}"
                style="width:70px; height:70px; object-fit:cover;
                       border-radius:5px; flex-shrink:0;"
            >

            <div style="flex:1; min-width:0; padding-right:24px;">
                <h4 style="margin:0 0 6px; font-size:0.95rem;">
                    ${escapeHTML(item.name)}
                </h4>

                <p style="margin:0 0 6px; font-size:0.85rem; color:#666;">
                    Size: US ${escapeHTML(item.size)}
                </p>

                <p style="margin:0 0 6px; font-size:0.85rem;">
                    Quantity: ${Number(item.quantity)}
                </p>

                <strong style="font-size:0.9rem;">
                    ${formattedPrice}
                </strong>
            </div>

            <button
                type="button"
                class="checkout-item-delete-btn"
                aria-label="Remove ${escapeHTML(item.name)} from cart"
                title="Remove item"
                onclick="deleteCartItem(${index})"
                style="position:absolute; top:8px; right:0;
                       background:none; border:none; cursor:pointer;
                       font-size:20px; color:#cc0000; padding:4px 8px;">
                &times;
            </button>
        </div>
    `;

    targetSummaryContainer.insertAdjacentHTML("beforeend", itemHTML);
});

 if (subtotalEl) {
    subtotalEl.textContent = pesoFormatter.format(runningSubtotal);
  }
  const shippingInfo = computeGeographicShippingRate(runningSubtotal);

  const shippingFee = shippingInfo.rate;

  if (shippingEl) {
    shippingEl.textContent = shippingInfo.text;
  }

  // Calculate the coupon discount.
  const discountRate = Number(activeCouponRate) || 0;
  const discountAmount = runningSubtotal * discountRate;

  if (discountEl) {
    discountEl.textContent = `-${pesoFormatter.format(discountAmount)}`;
  }

    const discountLabelEl = document.getElementById('active-coupon-label');

    if (discountWrapper && discountEl) {
        if (discountAmount > 0) {
            discountWrapper.style.display = 'flex';
            if (discountLabelEl) discountLabelEl.textContent = 'WELCOME20';
            discountEl.textContent = `-${pesoFormatter.format(discountAmount)}`;
        } else {
            discountWrapper.style.display = 'none';
            if (discountLabelEl) discountLabelEl.textContent = '';
            discountEl.textContent = '-₱0.00';
        }
    }

  // Calculate the final amount.
  const grandTotal = Math.max(
    0,
    runningSubtotal - discountAmount + shippingFee
  );

  if (grandTotalEl) {
    grandTotalEl.textContent = pesoFormatter.format(grandTotal);
  }

  // Refresh the payment button state without changing verification.
  if (typeof togglePayPalButtonContainerState === 'function') {
    togglePayPalButtonContainerState(isUserDataValidated);
  }
}


// ---------------------------------------------------------
// ACCOUNT PRIVACY SELECTION ANIMATOR LISTENER
// ---------------------------------------------------------

async function initializeAccountOptInToggle() {
    const accountCheckbox = document.getElementById(
        'save-info-account-checkbox'
    );
    const passwordBox = document.getElementById(
        'password-creation-box'
    );
    const passwordInput = document.getElementById('reg-password');
    const accountLabel = document.getElementById(
        'save-info-account-label'
    );

    if (!accountCheckbox || !passwordBox || !passwordInput) {
        return;
    }

    const client = window.supabaseClient;

    let loggedIn = false;

    if (client?.auth) {
        try {
            const { data, error } = await client.auth.getSession();

            if (error) throw error;

            loggedIn = Boolean(data.session?.user);
        } catch (error) {
            console.error(
                'Unable to check checkout login status:',
                error
            );
        }
    }

    // Configure the checkbox for the customer's current session.
    if (loggedIn) {
        if (accountLabel) {
            accountLabel.textContent =
                'Save as my default delivery address';
        }

        // A logged-in customer does not need to create another account.
        accountCheckbox.checked = false;
        passwordBox.style.display = 'none';
        passwordInput.required = false;
        passwordInput.value = '';
    } else {
        if (accountLabel) {
            accountLabel.textContent =
                'Save my details and create an account for future purchases';
        }

        accountCheckbox.checked = false;
        passwordBox.style.display = 'none';
        passwordInput.required = false;
        passwordInput.value = '';
    }

       // Guests need a password only when they opt into account creation.
    accountCheckbox.addEventListener('change', () => {
        if (loggedIn) {
            passwordBox.style.display = 'none';
            passwordInput.required = false;
            passwordInput.value = '';
            return;
        }

        if (accountCheckbox.checked) {
            passwordBox.style.display = 'block';
            passwordInput.required = true;
        } else {
            passwordBox.style.display = 'none';
            passwordInput.required = false;
            passwordInput.value = '';
        }
    });
}
        
// ==========================================================================
// 6. EXPLICIT CHECKOUT FORM SUBMISSION
// ==========================================================================

function initializeExplicitFormSubmission() {
    const form = document.getElementById('checkout-registration-form');
    const saveBtn = document.getElementById('save-profile-details-btn');
    const editCheckbox = document.getElementById('checkout-edit-details');
    const status = document.getElementById('checkout-profile-status');

    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!form.checkValidity()) {
            form.reportValidity();
            return;
        }

        const shipRegion = document.getElementById('ship-region');
        const shipCity = document.getElementById('ship-city');

        if (!shipRegion?.value || !shipCity?.value) {
            alert('Please select both a Region and City / Municipality.');
            return;
        }

        const accountCheckbox = document.getElementById('save-info-account-checkbox');
        const client = window.supabaseClient;
        let accountStatusNote = '';

        // Handle saving default address (logged-in) or creating a new account (guest opt-in)
        if (accountCheckbox && accountCheckbox.checked && client?.auth) {
            const fullNameParts = (document.getElementById('reg-full-name')?.value || '').trim().split(/\s+/);
            const firstName = fullNameParts.shift() || '';
            const lastName = fullNameParts.join(' ');

            const metadataPayload = {
                first_name: firstName,
                last_name: lastName,
                phone: document.getElementById('reg-phone')?.value.trim() || '',
                ship_unit: document.getElementById('ship-unit')?.value.trim() || '',
                ship_street: document.getElementById('ship-street')?.value.trim() || '',
                ship_brgy: document.getElementById('ship-brgy')?.value.trim() || '',
                ship_zip: document.getElementById('ship-zip')?.value.trim() || '',
                ship_region_code: shipRegion.value,
                ship_city_code: shipCity.value,
                ship_city_name: shipCity.options[shipCity.selectedIndex]?.text || '',
                ship_region_name: shipRegion.options[shipRegion.selectedIndex]?.text || ''
            };

            const { data: { session } } = await client.auth.getSession();

            if (session?.user) {
                // Logged-in user updating their saved address
                const { error: updateErr } = await client.auth.updateUser({ data: metadataPayload });
                if (updateErr) {
                    alert('Could not save your updated address: ' + updateErr.message);
                    return;
                }
                accountStatusNote = ' Default delivery address saved.';
            } else {
                // Guest opting to create a new account during checkout
                const email = document.getElementById('reg-email')?.value.trim() || '';
                const password = document.getElementById('reg-password')?.value || '';

                // 1. Server-side check against Supabase Auth users
                const checkRes = await fetch('/api/auth/check-email', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email })
                });

                if (!checkRes.ok) {
                    alert('Unable to verify email availability right now. Please try again.');
                    return;
                }

                const checkData = await checkRes.json();

                if (checkData.exists) {
                    alert('This email is already registered. Please go to Account Page and sign in to your existing account, or uncheck "Create an account" to continue as a guest.');
                    return;
                }

                // 2. Proceed with account creation only if email is brand new
                const { data: signUpData, error: signUpErr } = await client.auth.signUp({
                    email,
                    password,
                    options: {
                        emailRedirectTo: `${window.location.origin}/account.html`,
                        data: metadataPayload
                    }
                });

                // Detect if email is already registered (Supabase returns an error OR an empty identities array)
                const alreadyExists =
                    (signUpErr && /already registered|already exists/i.test(signUpErr.message)) ||
                    (signUpData?.user && Array.isArray(signUpData.user.identities) && signUpData.user.identities.length === 0);

                if (alreadyExists) {
                    alert('An account with this email already exists. Please sign in first, or uncheck "Create an account" to continue as a guest.');
                    return;
                }

                if (signUpErr) {
                    alert('Account creation failed: ' + signUpErr.message);
                    return;
                }

                accountStatusNote = ' Account created! Please check your email inbox (and spam folder) to confirm your email address.';
            }
        }

        isUserDataValidated = true;

        // Exit edit mode and re-lock fields if the user was editing
        if (editCheckbox && editCheckbox.checked) {
            editCheckbox.checked = false;
            const fieldIds = [
                'reg-full-name', 'reg-email', 'reg-phone',
                'ship-unit', 'ship-street', 'ship-brgy',
                'ship-zip', 'ship-region', 'ship-city'
            ];
            fieldIds.forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                if (el.tagName === 'SELECT') el.disabled = true;
                else el.readOnly = true;
            });
        }

        if (status) {
            status.textContent = 'Details verified! You may now complete your payment below.' + accountStatusNote;
            status.style.color = '#27ae60';
        }

        if (saveBtn) {
            saveBtn.textContent = '✅ DETAILS VERIFIED';
            saveBtn.style.background = '#27ae60';
        }

        renderCheckoutOrderSummary();
        togglePayPalButtonContainerState(true);

        if (paypalActionsRef) {
            paypalActionsRef.enable();
        } else {
            initializePayPalIntegration();
        }
    });

    form.addEventListener('input', () => {
        if (isUserDataValidated) {
            isUserDataValidated = false;
            if (paypalActionsRef) paypalActionsRef.disable();
            if (saveBtn) {
                saveBtn.textContent = 'RE-VERIFY UPDATED DETAILS';
                saveBtn.style.background = '#d35400';
            }
            renderCheckoutOrderSummary();
            togglePayPalButtonContainerState(false);
        }
    });
}


// ==========================================================================
// 7. PAYMENT VISIBILITY STATE
// ==========================================================================

function togglePayPalButtonContainerState(isUnlocked = false) {
    const container = document.getElementById('paypal-checkout-button-container');
    const lockText = document.getElementById('paypal-lock-instruction-text');

    if (!container) {
        console.error("❌ PayPal button container was not found.");
        return;
    }

    if (isUnlocked) {

        // Show the success message.
        if (lockText) {
            lockText.textContent =
                "✓ Delivery address verified & Account configured. PayPal checkout unlocked.";

            lockText.style.color = "#2ecc71";
            lockText.style.display = "block";
        }

        // Show PayPal container.
        container.classList.remove('payment-buttons-hidden');
        container.classList.add('payment-buttons-visible');

        console.log("✅ Payment section unlocked.");

    } else {

        // Show the instruction message.
        if (lockText) {
            lockText.textContent =
                "⚠️ Complete and submit the Registration Form on the right to authorize payment.";

            lockText.style.color = "#d35400";
            lockText.style.display = "block";
        }

        // Hide PayPal container.
        container.classList.remove('payment-buttons-visible');
        container.classList.add('payment-buttons-hidden');

        console.log("🔒 Payment section locked.");
    }
}


// Make the function available to other scripts if necessary.
window.togglePayPalButtonContainerState =
    togglePayPalButtonContainerState;


// ==========================================================================
// 8. PAYPAL BUTTON INTEGRATION
// ==========================================================================

let paypalButtonsRendered = false;

function initializePayPalIntegration() {

    // Prevent PayPal from being rendered multiple times.
    if (paypalButtonsRendered) {
        console.log("ℹ️ PayPal buttons already rendered.");
        return;
    }

    if (!window.paypal) {
        console.error("❌ PayPal JavaScript SDK is not loaded.");
        return;
    }

    const container = document.getElementById('paypal-checkout-button-container');

    if (!container) {
        console.error("❌ #paypal-checkout-button-container was not found.");
        return;
    }

    if (!isUserDataValidated) {
        console.log("🔒 PayPal remains locked until delivery information is verified.");
        return;
    }

    console.log("🟢 Starting PayPal button rendering...");

    // Prevent another rendering attempt.
    paypalButtonsRendered = true;

    window.paypal.Buttons({

        // --------------------------------------------------------------
        // PAYPAL INITIALIZATION
        // --------------------------------------------------------------
    style: {
        layout: 'vertical',
        color: 'gold',
        shape: 'rect',
        borderRadius: 30,
        tagline: false
    },
        onInit: function(data, actions) {

            paypalActionsRef = actions;

            if (isUserDataValidated) {
                actions.enable();

                console.log("✅ PayPal buttons enabled.");
            } else {
                actions.disable();

                console.log("🔒 PayPal buttons disabled.");
            }
        },


        // --------------------------------------------------------------
        // CREATE PAYPAL ORDER
        // --------------------------------------------------------------
        createOrder: async function(data, actions) {
    try {
        const currentCart =
            typeof getFreshCartState === "function"
                ? getFreshCartState()
                : [];

        if (!currentCart.length) {
            alert("Your shopping cart is currently empty.");
            throw new Error("Your shopping cart is empty.");
        }

        // Get the shipping region selected on checkout.
        const regionSelect = document.getElementById("ship-region");
        const citySelect = document.getElementById("ship-city");
        const regionCode = regionSelect?.value || "";

        // Send the coupon only when the checkout currently considers it applied.
        const couponCode =
            typeof activeCouponRate !== "undefined" &&
            activeCouponRate > 0
                ? "WELCOME20"
                : "";

        // Build shipping payload directly from the checkout form fields (works for both Guests & Logged-In users)
        const shippingAddressPayload = {
            full_name: document.getElementById("reg-full-name")?.value.trim() || "Valued Customer",
            address_line_1: [
                document.getElementById("ship-unit")?.value.trim(),
                document.getElementById("ship-street")?.value.trim()
            ].filter(Boolean).join(" "),
            address_line_2: document.getElementById("ship-brgy")?.value.trim()
                ? "Brgy. " + document.getElementById("ship-brgy").value.trim()
                : "",
            admin_area_2: citySelect?.options[citySelect.selectedIndex]?.text || "",
            admin_area_1: regionSelect?.options[regionSelect.selectedIndex]?.text || "",
            postal_code: document.getElementById("ship-zip")?.value.trim() || "",
            country_code: "PH"
        };

        const { data: { session } } = window.supabaseClient?.auth
        ? await window.supabaseClient.auth.getSession()
        : { data: { session: null 

        } 
        };
        const response = await fetch("/api/orders", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                cartItems: currentCart,
                regionCode,
                userId: session?.user?.id || null,
                customerEmail: session?.user?.email || document.getElementById("reg-email")?.value.trim() || "",
                couponCode,
                shipping: shippingAddressPayload
            })
        });
        const orderData = await response.json();

        if (!response.ok || !orderData.id) {
            throw new Error(
                orderData.error || "Could not create the PayPal order."
            );
        }

        console.log("💰 Server-created PayPal order:", orderData.id);

        return orderData.id;
    } catch (error) {
        console.error("❌ PayPal order creation failed:", error);
        alert("Unable to start PayPal checkout: " + error.message);
        throw error;
    }
},

// --------------------------------------------------------------
        // PAYMENT APPROVED
        // --------------------------------------------------------------

onApprove: async function(data, actions) {
    try {
        console.log(
            "✅ PayPal approved. Verifying and capturing payment..."
        );

        const response = await fetch(
            `/api/orders/${data.orderID}/capture`,
            { method: "POST" }
        );

        const captureData = await response.json();

        if (
    !response.ok ||
    captureData.status !== 'COMPLETED' ||
    !captureData.receiptToken
    )   {
    throw new Error(
        captureData.error ||
        'Payment or receipt confirmation could not be verified.'
    );
}
        if (typeof clearCurrentUserCart === 'function') {
            clearCurrentUserCart();
        }
        localStorage.removeItem('user_shopping_cart');

        activeCouponRate = 0;

        const couponInput = document.getElementById('coupon-code-input');
        const couponFeedback = document.getElementById('coupon-feedback-message');
        const discountWrapper = document.getElementById('coupon-discount-wrapper');
        const discountLabelEl = document.getElementById('active-coupon-label');
        const discountEl = document.getElementById('checkout-discount');

        if (couponInput) couponInput.value = '';
        if (couponFeedback) couponFeedback.textContent = '';
        if (discountLabelEl) discountLabelEl.textContent = '';
        if (discountEl) discountEl.textContent = '-₱0.00';
        if (discountWrapper) discountWrapper.style.display = 'none';
        
        if (typeof updateGlobalCartBadges === 'function') updateGlobalCartBadges();
        renderCheckoutOrderSummary();


        if (typeof window.showReceiptModal === 'function') {
            window.showReceiptModal(captureData.receiptToken);
        } else {
            window.location.href =
                'success.html?receipt=' +
                encodeURIComponent(captureData.receiptToken);
        }

        } catch (error) {
        // This resolves the error by catching and handling anything that went wrong above
        console.error("❌ Payment Verification Failed:", error);
        alert("There was an issue processing your payment: " + error.message);
}
},

        // --------------------------------------------------------------
        // PAYMENT CANCELLED
        // --------------------------------------------------------------

        onCancel: async function (data) {
            if (data?.orderID) {
        await fetch(`/api/orders/${encodeURIComponent(data.orderID)}/cancel`, { method: 'POST' });
        }
    },


        // --------------------------------------------------------------
        // PAYMENT ERROR
        // --------------------------------------------------------------

        onError: function(error) {

            console.error(
                "❌ PayPal button error:",
                error
            );

            // Allow another render attempt if PayPal failed.
            paypalButtonsRendered = false;
        }

    })

    .render('#paypal-checkout-button-container')

    .then(function() {

        console.log(
            "✅ PayPal buttons rendered successfully."
        );

    })

    .catch(function(error) {

        paypalButtonsRendered = false;

        console.error(
            "❌ PayPal button rendering failed:",
            error
        );
    });
}

// Ensure the window map remains intact across scripting files
window.togglePayPalButtonContainerState = togglePayPalButtonContainerState;
