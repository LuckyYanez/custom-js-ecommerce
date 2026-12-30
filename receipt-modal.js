// receipt-modal.js
(function () {
    const moneyFormatter = new Intl.NumberFormat('en-PH', {
        style: 'currency',
        currency: 'PHP'
    });

    function formatMoney(value) {
        return moneyFormatter.format(Number(value) || 0);
    }

    function formatShippingAddress(address) {
        if (!address) return 'Delivery address unavailable for this order.';
        if (typeof address === 'string') {
            return address.trim() || 'Delivery address unavailable for this order.';
        }

        const parts = [
            address.unit,
            address.street,
            address.barangay || address.brgy,
            address.city,
            address.region,
            address.zip || address.postal_code
        ]
            .filter(v => v !== null && v !== undefined)
            .map(v => String(v).trim())
            .filter(Boolean);

        return parts.length ? parts.join(', ') : 'Delivery address unavailable for this order.';
    }

    async function injectReceiptModalMarkup() {
        let backdrop = document.getElementById('receipt-modal-backdrop');

        if (!backdrop) {
            const response = await fetch('/success.html');
            if (!response.ok) throw new Error('Could not load success.html template.');

            const rawHTML = await response.text();
            const doc = new DOMParser().parseFromString(rawHTML, 'text/html');
            backdrop = doc.getElementById('receipt-modal-backdrop');

            if (!backdrop) throw new Error('Could not find #receipt-modal-backdrop in success.html.');

            document.body.appendChild(backdrop);
        }

        if (backdrop.dataset.bound === 'true') return;
        backdrop.dataset.bound = 'true';

        const closeModal = () => {
            backdrop.hidden = true;
            document.body.style.overflow = '';
        };

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop && !backdrop.classList.contains('receipt-standalone-mode')) {
                closeModal();
            }
        });

        const closeBtn = document.getElementById('close-receipt-modal');
        if (closeBtn) closeBtn.addEventListener('click', closeModal);

        const errorCloseBtn = document.getElementById('modal-error-close-btn');
        if (errorCloseBtn) errorCloseBtn.addEventListener('click', closeModal);

        const continueBtn = document.getElementById('modal-continue-shopping');
        if (continueBtn) continueBtn.addEventListener('click', closeModal);

        const printBtn = document.getElementById('modal-print-receipt');
        if (printBtn) printBtn.addEventListener('click', () => window.print());

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !backdrop.hidden && !backdrop.classList.contains('receipt-standalone-mode')) {
                closeModal();
            }
        });
    }

    window.showReceiptModal = async function (receiptToken, options = {}) {
        await injectReceiptModalMarkup();

        const backdrop = document.getElementById('receipt-modal-backdrop');
        const closeBtn = document.getElementById('close-receipt-modal');
        const continueBtn = document.getElementById('modal-continue-shopping');

        if (options.standalone) {
            backdrop.classList.add('receipt-standalone-mode');
            if (closeBtn) closeBtn.hidden = true;
            if (continueBtn) {
                continueBtn.onclick = () => { window.location.href = 'index.html'; };
            }
        }

        const loadingEl = document.getElementById('modal-receipt-loading');
        const errorEl = document.getElementById('modal-receipt-error');
        const contentEl = document.getElementById('modal-receipt-content');

        if (loadingEl) loadingEl.hidden = false;
        if (errorEl) errorEl.hidden = true;
        if (contentEl) contentEl.hidden = true;
        backdrop.hidden = false;
        document.body.style.overflow = 'hidden';

        try {
            const response = await fetch('/api/orders/receipt/' + encodeURIComponent(receiptToken));
            const order = await response.json();

            if (!response.ok) {
                throw new Error(order.error || 'Unable to retrieve your order.');
            }

            const setModalText = (id, val) => {
                const el = document.getElementById(id);
                if (el) el.textContent = val ?? '';
                else console.warn('Receipt modal: missing element #' + id);
            };

            const deliveryStatus = String(order.status || 'PENDING').toUpperCase();
            const paymentStatus = String(order.payment_status || (deliveryStatus === 'COMPLETED' ? 'PAID' : 'UNPAID')).toUpperCase();
            const isPaid = paymentStatus === 'PAID';
            const status = String(order.status || '').toUpperCase();
            const isCompleted = status === 'COMPLETED';

            setModalText('modal-receipt-title', isPaid ? 'Thank You.' : 'Order Received');
            setModalText(
                'modal-receipt-message',
                isPaid
                    ? 'Your payment has been confirmed. Your order is now being prepared for delivery.'
                    : 'Your order is saved, but payment is not yet confirmed.'
            );
            setModalText('modal-receipt-status', deliveryStatus);
            setModalText('modal-receipt-payment-status', paymentStatus);
            setModalText('modal-receipt-title', isCompleted ? 'Thank You.' : 'Order Received');
            setModalText(
                'modal-receipt-message',
                isCompleted
                    ? 'Your payment has been confirmed. Keep this receipt for your records.'
                    : 'Your order is saved, but payment is not yet confirmed.'
            );
            setModalText('modal-receipt-status', status);
            setModalText('modal-receipt-payment-status', status);
            setModalText('modal-receipt-order-id', order.id);
            setModalText(
                'modal-receipt-date',
                order.created_at ? new Date(order.created_at).toLocaleString('en-PH') : '—'
            );
            setModalText('modal-receipt-shipping-address', formatShippingAddress(order.shipping_address));

            const itemsBody = document.getElementById('modal-receipt-items-body');
            if (itemsBody) {
                itemsBody.replaceChildren();

                for (const item of (order.order_items || [])) {
                    const row = document.createElement('tr');

                    const productCell = document.createElement('td');
                    productCell.textContent =
                        (item.product_name || item.product_id || 'Product') +
                        (item.size ? ' (Size: ' + item.size + ')' : '');

                    const quantityCell = document.createElement('td');
                    quantityCell.textContent = String(item.quantity);

                    const unitPriceCell = document.createElement('td');
                    unitPriceCell.textContent = formatMoney(item.unit_price);

                    const totalCell = document.createElement('td');
                    totalCell.textContent = formatMoney(Number(item.unit_price) * Number(item.quantity));

                    row.append(productCell, quantityCell, unitPriceCell, totalCell);
                    itemsBody.appendChild(row);
                }
            }

            setModalText('modal-receipt-subtotal', formatMoney(order.subtotal));

            // Separated Coupon Discount (20% Off)
            const discountAmount = Number(order.discount_amount) || 0;
            const discountRow = document.getElementById('modal-receipt-discount-row');
            if (discountRow) {
                discountRow.style.display = discountAmount > 0 ? 'flex' : 'none';
            }
            setModalText('modal-receipt-discount', '-' + formatMoney(discountAmount));

            // Separated Free Shipping Savings
            const shippingCost = Number(order.shipping_cost) || 0;
            const shippingEl = document.getElementById('modal-receipt-shipping');
            if (shippingEl) {
                if (shippingCost === 0 && Number(order.subtotal) >= 5000) {
                    shippingEl.innerHTML = `<s style="color:#9ca3af; font-weight:400; margin-right:6px;">₱150.00</s> <span style="color:#166534;">Free</span>`;
                } else {
                    shippingEl.textContent = formatMoney(shippingCost);
                }
            }

            setModalText('modal-receipt-total', formatMoney(order.total));

            if (loadingEl) loadingEl.hidden = true;
            if (contentEl) contentEl.hidden = false;
        } catch (err) {
            console.error('Receipt modal error:', err);
            if (loadingEl) loadingEl.hidden = true;
            if (errorEl) errorEl.hidden = false;
            setModalText('modal-receipt-error-message', err.message);
        }
    };
})();
