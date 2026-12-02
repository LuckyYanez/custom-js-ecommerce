// ========================================
// CHECK CURRENT SESSION
// ========================================

async function checkCurrentUser() {

    const {
        data: { session },
        error
    } = await supabaseClient.auth.getSession();

    if (error) {
        console.error('Unable to get current session:', error);
        showLoggedOutState();
        return;
    }

    if (!session) {
        showLoggedOutState();
        return;
    }

    console.log('Logged-in user:', session.user.email);

    showLoggedInState(session.user);
}


// ========================================
// SHOW LOGGED-OUT STATE
// ========================================

function showLoggedOutState() {

    const loggedOutSection =
        document.getElementById('logged-out-section');

    const loggedInSection =
        document.getElementById('logged-in-section');

    if (loggedOutSection) {
        loggedOutSection.style.display = 'block';
    }

    if (loggedInSection) {
        loggedInSection.style.display = 'none';
    }
}


// ========================================
// SHOW LOGGED-IN STATE
// ========================================

function showLoggedInState(user) {

    const loggedOutSection =
        document.getElementById('logged-out-section');

    const loggedInSection =
        document.getElementById('logged-in-section');
        console.log("Account user metadata:", user.user_metadata);
console.log("Account shipping region code:", user.user_metadata?.ship_region_code);

localStorage.setItem(
    "supabase_user_profile",
    JSON.stringify(user.user_metadata || {})
);
        localStorage.setItem("supabase_user_profile", JSON.stringify(user.user_metadata));

    if (loggedOutSection) {
        loggedOutSection.style.display = 'none';
    }

    if (loggedInSection) {
        loggedInSection.style.display = 'block';
    }


    // Email
    const emailElement =
        document.getElementById('account-email');

    if (emailElement) {
        emailElement.textContent = user.email || '';
    }


    // First name
    const firstName =
        user.user_metadata?.first_name || '';

    const lastName =
        user.user_metadata?.last_name || '';

    const phone = 
        user.user_metadata?.phone || '';
    
    

    // Full name
    const fullName =
        `${firstName} ${lastName}`.trim();

    const nameElement =
        document.getElementById('account-name');

    if (nameElement) {
        nameElement.textContent =
            fullName || 'Not provided';
    }

    // Welcome message
    const welcomeElement =
        document.getElementById('account-welcome');

    if (welcomeElement) {

        if (firstName) {
            welcomeElement.textContent =
                `Welcome, ${firstName}!`;
        } else {
            welcomeElement.textContent =
                'Welcome back!';
        }
    }

    // ???? NEW METADATA BINDINGS FOR INTERACTION DECK
    if (document.getElementById('display-first-name')) {
        document.getElementById('display-first-name').textContent = firstName || 'Not provided';

    }
    if (document.getElementById('display-last-name')) {
        document.getElementById('display-last-name').textContent = lastName || 'Not provided';
    }

    if (document.getElementById('account-phone')) {
    document.getElementById('account-phone').textContent =
        phone || 'Not provided';
    }
    // Populate saved address summary text blocks dynamically
    const addressSummary = document.getElementById('address-summary-text');
    if (addressSummary) {
        const u = user.user_metadata?.ship_unit || '';
        const s = user.user_metadata?.ship_street || '';
        const b = user.user_metadata?.ship_brgy || '';
        const c = user.user_metadata?.ship_city_name || '';
        const z = user.user_metadata?.ship_zip || '';

        if (s || c) {
            addressSummary.innerHTML = `???? <strong>Current Saved Address:</strong><br>${u} ${s}, Brgy. ${b}, ${c}, ${z}`;
        } else {
            addressSummary.textContent = "No shipping address saved yet.";
        }
    }

    // Initialize individual edit module forms
    initializeProfileFormManagers(user);
}

// ========================================
// LOGIN
// ========================================

async function handleLogin(event) {

    event.preventDefault();

    const emailInput =
        document.getElementById('login-email');

    const passwordInput =
        document.getElementById('login-password');

    const loginButton =
        document.getElementById('login-btn');

    const message =
        document.getElementById('login-message');


    const email =
        emailInput.value.trim();

    const password =
        passwordInput.value;


    message.textContent = '';

    loginButton.disabled = true;
    loginButton.textContent = 'Signing In...';


    const {
        data,
        error
    } = await supabaseClient.auth.signInWithPassword({
        email,
        password
    });


    if (error) {

        console.error('Login error:', error);

        message.textContent =
            error.message;

        loginButton.disabled = false;
        loginButton.textContent = 'Sign In';

        return;
    }


    console.log(
        'Successfully signed in:',
        data.user.email
    );


    showLoggedInState(data.user);

    loginButton.disabled = false;
    loginButton.textContent = 'Sign In';
}


// ========================================
// CREATE ACCOUNT
// ========================================

async function handleSignup(event) {

    event.preventDefault();

    const firstNameInput = document.getElementById('signup-first-name');
    const lastNameInput = document.getElementById('signup-last-name');
    const emailInput = document.getElementById('signup-email');
    const passwordInput = document.getElementById('signup-password');
    const marketingCheckbox = document.getElementById('marketing-opt-in');
    const signupButton = document.getElementById('signup-btn');
    const message = document.getElementById('signup-message');
    const phoneInput = document.getElementById("signup-phone");
    const unitInput = document.getElementById("signup-ship-unit");
    const streetInput = document.getElementById("signup-ship-street");
    const barangayInput = document.getElementById("signup-ship-brgy");
    const zipInput = document.getElementById("signup-ship-zip");
    const regionInput = document.getElementById("signup-ship-region");
    const cityInput = document.getElementById("signup-ship-city");


    const firstName =
        firstNameInput.value.trim();

    const lastName =
        lastNameInput.value.trim();

    const email =
        emailInput.value.trim();

    const password =
        passwordInput.value;

    const marketingOptIn =
        marketingCheckbox.checked;


    message.textContent = '';

    signupButton.disabled = true;
    signupButton.textContent = 'Creating Account...';


    const { data, error } = await supabaseClient.auth.signUp({
    email,
    password,
    options: {
        data: {
            first_name: firstName,
            last_name: lastName,
            phone: phoneInput.value.trim(),
            marketing_opt_in: marketingOptIn,

            ship_unit: unitInput.value.trim(),
            ship_street: streetInput.value.trim(),
            ship_brgy: barangayInput.value.trim(),
            ship_zip: zipInput.value.trim(),
            ship_region_code: regionInput.value,
            ship_city_code: cityInput.value,
            ship_city_name:
                cityInput.options[cityInput.selectedIndex]?.text || ""
        }
    }
});


    if (error) {

        console.error('Signup error:', error);

        message.textContent =
            error.message;

        signupButton.disabled = false;
        signupButton.textContent = 'Create Account';

        return;
    }


    console.log(
        'Account created:',
        data.user
    );


    /*
     * Supabase normally requires email confirmation
     * when that setting is enabled.
     */

    if (data.session) {

        // User was automatically signed in.
        showLoggedInState(data.user);

    } else {

        message.textContent =
            'Account created successfully. Please check your email to confirm your account.';

    }


    signupButton.disabled = false;
    signupButton.textContent = 'Create Account';
}


// ========================================
// LOGOUT
// ========================================

async function handleLogout() {

    const logoutButton =
        document.getElementById('logout-btn');

    const message =
        document.getElementById('logout-message');


    logoutButton.disabled = true;
    logoutButton.textContent = 'Signing Out...';


    const { error } =
        await supabaseClient.auth.signOut();


    if (error) {

        console.error(
            'Logout error:',
            error
        );

        message.textContent =
            'Unable to sign out. Please try again.';

        logoutButton.disabled = false;
        logoutButton.textContent = 'Sign Out';

        return;
    }


    console.log('User signed out.');

    showLoggedOutState();

    logoutButton.disabled = false;
    logoutButton.textContent = 'Sign Out';
}


// ========================================
// PASSWORD SHOW / HIDE
// ========================================

function setupPasswordToggle(
    inputId,
    buttonId
) {

    const passwordInput =
        document.getElementById(inputId);

    const toggleButton =
        document.getElementById(buttonId);


    if (!passwordInput || !toggleButton) {
        return;
    }


    toggleButton.addEventListener(
        'click',
        () => {

            if (
                passwordInput.type ===
                'password'
            ) {

                passwordInput.type =
                    'text';

                toggleButton.textContent =
                    'Hide';

            } else {

                passwordInput.type =
                    'password';

                toggleButton.textContent =
                    'Show';
            }

        }
    );
}


// ========================================
// AUTH STATE LISTENER
// ========================================

function initializeAuthListener() {

    supabaseClient.auth.onAuthStateChange(
        (event, session) => {

            console.log(
                'Auth state changed:',
                event
            );


            if (session) {

                showLoggedInState(
                    session.user
                );

            } else {

                showLoggedOutState();

            }

        }
    );
}


// ========================================
// PAGE INITIALIZATION
// ========================================

document.addEventListener(
    'DOMContentLoaded',
    () => {

        // Login form
        const loginForm =
            document.getElementById('login-form');

        if (loginForm) {

            loginForm.addEventListener(
                'submit',
                handleLogin
            );

        }


        // Signup form
        const signupForm =
            document.getElementById('signup-form');

        if (signupForm) {

            signupForm.addEventListener(
                'submit',
                handleSignup
            );

        }


        // Logout
        const logoutButton =
            document.getElementById('logout-btn');

        if (logoutButton) {

            logoutButton.addEventListener(
                'click',
                handleLogout
            );

        }


        // Password toggles
        setupPasswordToggle(
            'login-password',
            'login-password-toggle'
        );

        setupPasswordToggle(
            'signup-password',
            'signup-password-toggle'
        );


        // Check existing Supabase session
        checkCurrentUser();


        // Listen for login/logout/session changes
        initializeAuthListener();

        initializeSignupLocationDropdowns();

    }

    
);

// ==========================================================================
// PROFILE EDITING & CASCADING GEOGRAPHIC LOCATION FORM MANAGERS
// ==========================================================================
function initializeProfileFormManagers(user) {
    const editProfileBtn = document.getElementById('edit-profile-btn');
    const cancelProfileBtn = document.getElementById('cancel-profile-btn');
    const profileDisplayView = document.getElementById('profile-display-view');
    const profileEditForm = document.getElementById('profile-edit-form');

    const manageAddressesBtn = document.getElementById('manage-addresses-btn');
    const cancelAddressBtn = document.getElementById('cancel-address-btn');
    const addressDisplayView = document.getElementById('address-display-view');
    const addressEditForm = document.getElementById('address-edit-form');

    const accShipRegion = document.getElementById('acc-ship-region');
    const accShipCity = document.getElementById('acc-ship-city');

    // 1. Profile Field Displays Toggle
    if (editProfileBtn && profileEditForm && profileDisplayView) {
        editProfileBtn.addEventListener('click', () => {
            document.getElementById('edit-first-name').value = user.user_metadata?.first_name || '';
            document.getElementById('edit-last-name').value = user.user_metadata?.last_name || '';
            document.getElementById('edit-phone').value = user.user_metadata?.phone || '';
            profileDisplayView.style.display = 'none';
            profileEditForm.style.display = 'block';
        });
    }

    if (cancelProfileBtn) {
        cancelProfileBtn.addEventListener('click', () => {
            profileEditForm.style.display = 'none';
            profileDisplayView.style.display = 'block';
        });
    }

    // 2. Transmit profile updates to Supabase Metadata Auth schemas
    if (profileEditForm) {
        profileEditForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const feedback = document.getElementById('profile-edit-message');
            feedback.textContent = "Saving changes...";
            feedback.style.color = "#333";

            const { data, error } = await supabaseClient.auth.updateUser({
                data: {
                    first_name: document.getElementById('edit-first-name').value.trim(),
                    last_name: document.getElementById('edit-last-name').value.trim(),
                    phone: document.getElementById('edit-phone').value.trim()
                }
            });
            console.log("Address update error:", error);
console.log(
    "Saved user metadata:",
    data?.user?.user_metadata
);

            if (error) {
                feedback.textContent = `Error: ${error.message}`;
                feedback.style.color = "#e74c3c";
                return;
            }

            feedback.textContent = "??? Profile updated successfully!";
            feedback.style.color = "#2ecc71";
            setTimeout(() => { location.reload(); }, 1000);
        });
    }

    // 3. Address Field Displays Toggle & Dynamic PSGC Fetch Triggers
    if (manageAddressesBtn && addressEditForm && addressDisplayView) {
        manageAddressesBtn.addEventListener('click', async () => {
            document.getElementById('acc-ship-unit').value = user.user_metadata?.ship_unit || '';
            document.getElementById('acc-ship-street').value = user.user_metadata?.ship_street || '';
            document.getElementById('acc-ship-brgy').value = user.user_metadata?.ship_brgy || '';
            document.getElementById('acc-ship-zip').value = user.user_metadata?.ship_zip || '';

            addressDisplayView.style.display = 'none';
            addressEditForm.style.display = 'block';

            await loadAccountRegionalListing(user);
        });
    }

    if (cancelAddressBtn) {
        cancelAddressBtn.addEventListener('click', () => {
            addressEditForm.style.display = 'none';
            addressDisplayView.style.display = 'block';
        });
    }

    // 4. Transmit full logistics address payload objects to Supabase
    if (addressEditForm) {
        addressEditForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const feedback = document.getElementById('address-edit-message');
            feedback.textContent = "Updating saved address profile...";
            feedback.style.color = "#333";
            
            const regionEl = document.getElementById('acc-ship-region');
            const cityEl = document.getElementById('acc-ship-city');

            const { data, error } = await supabaseClient.auth.updateUser({
                data: {
                    ship_unit: document.getElementById('acc-ship-unit').value.trim(),
                    ship_street: document.getElementById('acc-ship-street').value.trim(),
                    ship_brgy: document.getElementById('acc-ship-brgy').value.trim(),
                    ship_zip: document.getElementById('acc-ship-zip').value.trim(),
                    ship_region_code: regionEl.value,
                    ship_city_code: cityEl.value,
                    ship_city_name: cityEl.options[cityEl.selectedIndex].text
                }
            });

            if (error) {
                feedback.textContent = `Error: ${error.message}`;
                feedback.style.color = "#e74c3c";
                return;
            }

            feedback.textContent = "??? Address updated successfully!";
            feedback.style.color = "#2ecc71";
            setTimeout(() => { location.reload(); }, 1000);
        });
    }
}

// ==========================================================================
// 5. SECURE INTERNAL SERVER-PROXY GEOGRAPHIC DATA INJECTIONS
// ==========================================================================
const MASTER_PSGC_API = "https://psgc.gitlab.io/api";

async function loadAccountRegionalListing(user) {
    const rDropdown = document.getElementById('acc-ship-region');
    const cDropdown = document.getElementById('acc-ship-city'); // Target the select dropdown, not input
    if (!rDropdown || !cDropdown) return;

    try {
        const response = await fetch(MASTER_PSGC_API + "/regions/");
        if (!response.ok) throw new Error("Internal route connection dropped");
        
        const regions = await response.json();
        regions.sort((a, b) => a.name.localeCompare(b.name));

        let html = '<option value="">-- Select Region --</option>';
        regions.forEach(r => {
            // ??? FIXED: Changed r.id to r.code to match official API definitions
            html += `<option value="${r.code}">${r.name}</option>`; 
        });
        rDropdown.innerHTML = html;

        // ??? FIXED: Added the missing change event listener to unfreeze city cascades!
        rDropdown.addEventListener('change', function() {
            handleAccountLocationCascades(rDropdown, cDropdown);
        });

        // Auto-select existing saved database settings if present
        if (user.user_metadata?.ship_region_code) {
            rDropdown.value = user.user_metadata.ship_region_code;
            await handleAccountLocationCascades(rDropdown, cDropdown, user.user_metadata.ship_city_code);
        }
    } catch (err) {
        console.error("Account Region Load Failure:", err);
        rDropdown.innerHTML = '<option value="">Failed to load regions</option>';
    }
}

async function handleAccountLocationCascades(rEl, cEl, preselectedValue = "") {
    if (!cEl) return;
    
    cEl.innerHTML = '<option value="">Loading cities...</option>';
    cEl.disabled = true;
    if (!rEl.value) {
        cEl.innerHTML = '<option value="">Select Region First</option>';
        return;
    }

    try {
        const targetUrl = MASTER_PSGC_API + "/regions/" + rEl.value + "/cities-municipalities/";
        const response = await fetch(targetUrl);
        if (!response.ok) throw new Error("Internal route error");
        
        const entries = await response.json();
        entries.sort((a, b) => a.name.localeCompare(b.name));

        let html = '<option value="">-- Select City / Municipality --</option>';
        entries.forEach(c => {
            html += `<option value="${c.code}">${c.name}</option>`;
        });

        cEl.innerHTML = html;
        cEl.disabled = false;

        if (preselectedValue) {
            cEl.value = preselectedValue;
        }
    } catch (err) {
        console.error("Account City Load Failure:", err);
        cEl.innerHTML = '<option value="">Failed to load cities</option>';
    }
}

// Also required by your 1st JS file on page load (DOMContentLoaded)
async function initializeSignupLocationDropdowns() {
    const rDropdown = document.getElementById('signup-ship-region');
    const cDropdown = document.getElementById('signup-ship-city');
    if (!rDropdown || !cDropdown) return;

    try {
        const response = await fetch(MASTER_PSGC_API + "/regions/");
        if (!response.ok) throw new Error("Failed to load signup regions");
        
        const regions = await response.json();
        regions.sort((a, b) => a.name.localeCompare(b.name));

        let html = '<option value="">-- Select Region --</option>';
        regions.forEach(r => {
            html += `<option value="${r.code}">${r.name}</option>`;
        });
        rDropdown.innerHTML = html;

        rDropdown.addEventListener('change', function() {
            handleAccountLocationCascades(rDropdown, cDropdown);
        });
    } catch (err) {
        console.error("Signup Region Load Failure:", err);
        rDropdown.innerHTML = '<option value="">Failed to load regions</option>';
    }
}
