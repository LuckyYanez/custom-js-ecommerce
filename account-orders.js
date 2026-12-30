(function () {
    const { useState, useEffect } = React;
    const e = React.createElement;

    const PAGE_SIZE = 5;

    const pesoFormatter = new Intl.NumberFormat('en-PH', {
        style: 'currency',
        currency: 'PHP'
    });

    function formatAddress(addr) {
        if (!addr) return '';
        if (typeof addr === 'string') return addr;
        return [addr.unit, addr.street, addr.barangay, addr.city, addr.region, addr.zip]
            .filter(Boolean)
            .join(', ');
    }

    function AccountOrderHistory() {
        const [user, setUser] = useState(null);
        const [orders, setOrders] = useState([]);
        const [catalogMap, setCatalogMap] = useState({});
        const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
        const [loading, setLoading] = useState(true);
        const [cancellingId, setCancellingId] = useState(null);
        const [errorMsg, setErrorMsg] = useState('');

        // 1. Load products.json once so order rows can display each item's thumbnail icon
        useEffect(() => {
            let cancelled = false;
            fetch('/products.json')
                .then((res) => (res.ok ? res.json() : []))
                .then((data) => {
                    if (cancelled) return;
                    const list = Array.isArray(data) ? data : (data.products || []);
                    const map = {};
                    list.forEach((p) => {
                        map[String(p.id)] =
                            p.images?.thumb1 || p.images?.main1 || 'assets/Shoes/shoes-gray%20icon1.webp';
                    });
                    setCatalogMap(map);
                })
                .catch(() => {});
            return () => { cancelled = true; };
        }, []);

        // 2. Track active Supabase session
        useEffect(() => {
            const client = window.supabaseClient;
            if (!client?.auth) {
                setLoading(false);
                setErrorMsg('Unable to connect to your account.');
                return;
            }

            client.auth.getSession().then(({ data }) => {
                setUser(data.session?.user || null);
                if (!data.session?.user) setLoading(false);
            });

            const { data } = client.auth.onAuthStateChange((_event, session) => {
                setUser(session?.user || null);
                if (!session?.user) {
                    setOrders([]);
                    setLoading(false);
                }
            });

            return () => data?.subscription?.unsubscribe();
        }, []);

        // 3. Fetch user's orders + items from Supabase
        useEffect(() => {
            if (!user) return;
            let cancelled = false;

            async function fetchUserOrders() {
                setLoading(true);
                setErrorMsg('');
                try {
                    const client = window.supabaseClient;
                    const { data, error } = await client
                        .from('orders')
                        .select(`
                            id,
                            status,
                            payment_status,
                            total,
                            payment_method,
                            shipping_address,
                            receipt_token,
                            created_at,
                            order_items (
                                id,
                                product_id,
                                product_name,
                                size,
                                quantity,
                                unit_price
                            )
                        `)
                        .order('created_at', { ascending: false });

                    if (error) throw error;
                    if (!cancelled) {
                        setOrders(Array.isArray(data) ? data : []);
                        setVisibleCount(PAGE_SIZE);
                    }
                } catch (err) {
                    console.error('Order history fetch error:', err);
                    if (!cancelled) setErrorMsg('Unable to load your orders right now.');
                } finally {
                    if (!cancelled) setLoading(false);
                }
            }

            fetchUserOrders();
            return () => { cancelled = true; };
        }, [user]);

        // 4. Cancel order handler
        async function handleCancelOrder(orderId) {
            if (!window.confirm('Are you sure you want to cancel this order?')) return;

            const client = window.supabaseClient;
            if (!client) return;

            setCancellingId(orderId);
            try {
                const { error } = await client
                    .from('orders')
                    .update({
                        status: 'CANCELLED',
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', orderId);

                if (error) throw error;

                setOrders((prev) =>
                    prev.map((o) => (o.id === orderId ? { ...o, status: 'CANCELLED' } : o))
                );
            } catch (err) {
                console.error('Cancel order failed:', err);
                alert('Could not cancel order: ' + (err.message || 'Please try again.'));
            } finally {
                setCancellingId(null);
            }
        }

        if (!user && !loading) {
            return e('p', { className: 'orders-empty-note' }, 'Sign in to view your orders.');
        }

        if (loading) {
            return e('p', { className: 'orders-loading-note' }, 'Loading orders...');
        }

        if (errorMsg) {
            return e('p', { className: 'orders-error-note', style: { color: '#dc2626' } }, errorMsg);
        }

        if (orders.length === 0) {
            return e('p', { className: 'orders-empty-note' }, 'You have no orders yet.');
        }

        const displayedOrders = orders.slice(0, visibleCount);
        const hasMore = visibleCount < orders.length;

        return e(
            'div',
            { className: 'account-orders-widget' },
            e(
                'div',
                { className: 'orders-history-list' },
                displayedOrders.map((order) => {
                    const status = String(order.status || 'PENDING').toUpperCase();
                    const paymentStatus = String(order.payment_status || 'UNPAID').toUpperCase();
                    const canCancel = status === 'PENDING';
                    const dateStr = order.created_at
                        ? new Date(order.created_at).toLocaleDateString('en-PH', {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric'
                          })
                        : '—';
                    const addressStr = formatAddress(order.shipping_address);
                    const paymentLabel = order.payment_method || 'PayPal';
                    const items = Array.isArray(order.order_items) ? order.order_items : [];

                    return e(
                        'div',
                        { key: order.id, className: 'order-cart-card' },

                        // Header: Date + Status Pill
                        e(
                            'div',
                            { className: 'order-card-header' },
                            e('span', { className: 'order-date' }, dateStr),
                            e('span', { className: `order-status-pill status-${status.toLowerCase()}` }, status)
                        ),

                        // Cart-style Item Rows with Thumbnail & Quantity
                        e(
                            'div',
                            { className: 'order-items-stack' },
                            items.map((item) => {
                                const thumb =
                                    catalogMap[String(item.product_id)] ||
                                    'assets/Shoes/shoes-gray%20icon1.webp';

                                return e(
                                    'div',
                                    { key: item.id, className: 'order-cart-item-row' },
                                    e('img', {
                                        src: thumb,
                                        alt: item.product_name,
                                        className: 'order-item-thumb'
                                    }),
                                    e(
                                        'div',
                                        { className: 'order-item-details' },
                                        e('strong', { className: 'order-item-name' }, item.product_name),
                                        e(
                                            'span',
                                            { className: 'order-item-sub' },
                                            `Size: US ${item.size}  •  Qty: ${item.quantity}`
                                        )
                                    )
                                );
                            })
                        ),

                        // Shipping Address & Payment Method Details
                        (addressStr || paymentLabel) &&
                        e(
                                'div',
                                { className: 'order-meta-details' },
                                addressStr && e('div', null, e('strong', null, 'Ship to: '), addressStr),
                                e('div', null, e('strong', null, 'Payment: '), `${paymentLabel} (${paymentStatus})`)
                            ),

                        // Footer: Amount Paid + Receipt / Cancel Actions
                        e(
                            'div',
                            { className: 'order-card-footer' },
                            e(
                                'div',
                                { className: 'order-total-group' },
                                e('span', { className: 'order-total-label' }, 'Amount: '),
                                e('strong', { className: 'order-total-amt' }, pesoFormatter.format(order.total))
                            ),
                            e(
                                'div',
                                { className: 'order-card-actions' },
                                order.receipt_token &&
                                    e(
                                        'button',
                                        {
                                            type: 'button',
                                            className: 'secondary-account-button order-action-btn',
                                            onClick: () => {
                                                if (typeof window.showReceiptModal === 'function') {
                                                    window.showReceiptModal(order.receipt_token);
                                                }
                                            }
                                        },
                                        'Receipt'
                                    ),
                                canCancel &&
                                    e(
                                        'button',
                                        {
                                            type: 'button',
                                            className: 'order-cancel-btn',
                                            disabled: cancellingId === order.id,
                                            onClick: () => handleCancelOrder(order.id)
                                        },
                                        cancellingId === order.id ? 'Cancelling...' : 'Cancel Order'
                                    )
                            )
                        )
                    );
                })
            ),

            // Load More Button (shows 5 more at a time)
            hasMore &&
                e(
                    'div',
                    { style: { textAlign: 'center', marginTop: '16px' } },
                    e(
                        'button',
                        {
                            type: 'button',
                            className: 'secondary-account-button',
                            onClick: () => setVisibleCount((prev) => prev + PAGE_SIZE)
                        },
                        `Load More (${orders.length - visibleCount} remaining)`
                    )
                )
        );
    }

    document.addEventListener('DOMContentLoaded', () => {
        const host = document.getElementById('react-account-orders-root');
        if (host && window.React && window.ReactDOM) {
            ReactDOM.createRoot(host).render(e(AccountOrderHistory));
        }
    });
})();