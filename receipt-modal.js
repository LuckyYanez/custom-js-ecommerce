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
            address.full_name,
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

        // If we're on index.html or a product page, fetch the markup from success.html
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

        document.getElementById('close-receipt-modal').addEventListener('click', closeModal);
        document.getElementById('modal-error-close-btn').addEventListener('click', closeModal);
        document.getElementById('modal-continue-shopping').addEventListener('click', closeModal);
        document.getElementById('modal-print-receipt').addEventListener('click', () => window.print());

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
            closeBtn.hidden = true;
            continueBtn.onclick = () => { window.location.href = 'index.html'; };
        }

        const loadingEl = document.getElementById('modal-receipt-loading');
        const errorEl = document.getElementById('modal-receipt-error');
        const contentEl = document.getElementById('modal-receipt-content');

        loadingEl.hidden = false;
        errorEl.hidden = true;
        contentEl.hidden = true;
        backdrop.hidden = false;
        document.body.style.overflow = 'hidden';

        try {
            const response = await fetch('/api/orders/receipt/' + encodeURIComponent(receiptToken));
            const order = await response.json();

            if (!response.ok) {
                throw new Error(order.error || 'Unable to retrieve your order.');
            }

            const status = String(order.status || '').toUpperCase();
            const isCompleted = status === 'COMPLETED';

            document.getElementById('modal-receipt-title').textContent =
                isCompleted ? 'Thank You.' : 'Order Received';
            document.getElementById('modal-receipt-message').textContent =
                isCompleted
                    ? 'Your payment has been confirmed. Keep this receipt for your records.'
                    : 'Your order is saved, but payment is not yet confirmed.';
            document.getElementById('modal-receipt-status').textContent = status;
            document.getElementById('modal-receipt-payment-status').textContent = status;
            document.getElementById('modal-receipt-order-id').textContent = order.id;
            document.getElementById('modal-receipt-date').textContent = order.created_at
                ? new Date(order.created_at).toLocaleString('en-PH')
                : '—';
            document.getElementById('modal-receipt-shipping-address').textContent =
                formatShippingAddress(order.shipping_address);

            const itemsBody = document.getElementById('modal-receipt-items-body');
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

            document.getElementById('modal-receipt-subtotal').textContent = formatMoney(order.subtotal);
            document.getElementById('modal-receipt-discount').textContent = '-' + formatMoney(order.discount_amount);
            document.getElementById('modal-receipt-shipping').textContent = formatMoney(order.shipping_cost);
            document.getElementById('modal-receipt-total').textContent = formatMoney(order.total);

            loadingEl.hidden = true;
            contentEl.hidden = false;
        } catch (err) {
            console.error('Receipt modal error:', err);
            loadingEl.hidden = true;
            errorEl.hidden = false;
            document.getElementById('modal-receipt-error-message').textContent = err.message;
        }
    };
})();
