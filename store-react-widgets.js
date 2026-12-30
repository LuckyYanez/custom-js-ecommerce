(function () {
    const { useState, useEffect, useMemo, useRef } = React;
    const e = React.createElement;

    const pesoFormatter = new Intl.NumberFormat('en-PH', {
        style: 'currency',
        currency: 'PHP'
    });

    function getProductDetailUrl(productId) {
        return `product-detail.html?id=${encodeURIComponent(productId)}`;
    }

    function getProductThumbnail(product) {
        return product?.images?.thumb1 || product?.images?.main1 || 'assets/Shoes/shoes-gray%20icon1.webp';
    }

    function useCatalogProducts() {
        const [catalog, setCatalog] = useState([]);

        useEffect(() => {
            let cancelled = false;

            fetch('/products.json')
                .then((res) => (res.ok ? res.json() : []))
                .then((data) => {
                    if (cancelled) return;
                    const list = Array.isArray(data) ? data : (data.products || []);
                    setCatalog(
                        list.map((item) => ({
                            ...item,
                            isDiscontinued: String(item.status || '').toLowerCase() === 'discontinued'
                        }))
                    );
                })
                .catch((err) => console.error('Failed to load products.json:', err));

            return () => {
                cancelled = true;
            };
        }, []);

        return catalog;
    }

    // ======================================================================
    // 1. REACT LIVE SEARCH COMPONENT (<LiveSearchBar />)
    // ======================================================================
    function LiveSearchBar() {
        const catalog = useCatalogProducts();
        const [query, setQuery] = useState('');
        const [isOpen, setIsOpen] = useState(false);
        const wrapperRef = useRef(null);

        // Filter products in real time as the user types
              const filteredProducts = useMemo(() => {
          const trimmed = query.trim().toLowerCase();
          if (!trimmed || catalog.length === 0) return [];

          return catalog
              .filter(p =>
                  String(p.name || '').toLowerCase().includes(trimmed) ||
                  String(p.brand || '').toLowerCase().includes(trimmed) ||
                  String(p.gender || '').toLowerCase().includes(trimmed) ||
                  String(p.color || '').toLowerCase().includes(trimmed)
              )
              .slice(0, 6);
      }, [query, catalog]);

        // Close dropdown when clicking outside
        useEffect(() => {
            function handleClickOutside(event) {
                if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
                    setIsOpen(false);
                }
            }
            document.addEventListener('mousedown', handleClickOutside);
            return () => document.removeEventListener('mousedown', handleClickOutside);
        }, []);

        function handleSelectProduct(product) {
            setIsOpen(false);
            if (product.isDiscontinued) {
                window.location.href = `index.html?q=${encodeURIComponent(product.id)}`;
            } else {
                window.location.href = getProductDetailUrl(product.id);
            }
        }

            function handleFormSubmit(ev) {
          ev.preventDefault();
            if (filteredProducts.length > 0) {
            handleSelectProduct(filteredProducts[0]);
            }
        }

        return e(
            'div',
            { ref: wrapperRef, className: 'react-search-container', style: { position: 'relative', width: '100%' } },
            e(
                'form',
                { className: 'search-form', id: 'store-search-form', onSubmit: handleFormSubmit },
                e(
                    'div',
                    { className: 'search-input-wrapper' },
                    e('input', {
                        type: 'text',
                        name: 'q',
                        id: 'search-query',
                        placeholder: 'Search product...',
                        autoComplete: 'off',
                        className: 'search-input',
                        value: query,
                        onFocus: () => setIsOpen(true),
                        onChange: (ev) => {
                            setQuery(ev.target.value);
                            setIsOpen(true);
                        }
                    }),
                    query &&
                        e(
                            'button',
                            {
                                type: 'button',
                                ariaLabel: 'Clear search',
                                onClick: () => {
                                    setQuery('');
                                    setIsOpen(false);
                                },
                                style: {
                                    background: 'none',
                                    border: 'none',
                                    cursor: 'pointer',
                                    color: '#888',
                                    fontSize: '16px',
                                    padding: '0 6px'
                                }
                            },
                            '×'
                        ),
                    e(
                        'button',
                        { type: 'submit', title: 'Search', className: 'search-btn', 'aria-label': 'Search' },
                        e('img', {
                            src: 'assets/logo%20and%20icons/search.png',
                            alt: 'Search',
                            className: 'search-icon'
                        })
                    )
                )
            ),

            // Live Search Results Dropdown
            isOpen &&
                query.trim().length > 0 &&
                e(
                    'div',
                    { className: 'react-search-dropdown' },
                    filteredProducts.length === 0
                        ? e('div', { className: 'react-search-empty' }, `No products matching "${query}"`)
                        : filteredProducts.map((product) => {
                              const thumb = getProductThumbnail(product);

                                return e(
                                'div',
                                {
                                key: product.id,
                                className: 'react-search-item',
                                onClick: () => handleSelectProduct(product)
                                },

                                  e('img', { src: thumb, alt: product.name, className: 'react-search-thumb' }),
                                  e(
                                      'div',
                                      { className: 'react-search-meta' },
                                      e('span', { className: 'react-search-brand' }, product.brand),
                                      e('strong', { className: 'react-search-name' }, product.name)
                                  ),
                                  product.isDiscontinued
                                      ? e(
                                            'span',
                                            { style: { fontSize: '0.75rem', color: '#6b7280', fontStyle: 'italic' } },
                                            'No longer available'
                                        )
                                      : e('span', { className: 'react-search-price' }, pesoFormatter.format(product.price))
                                );
                          })
                        
                )
        );
}

    // ======================================================================
    // 2. REACT SUPABASE-ONLY WISHLIST CONTROLLER & DRAWER (<WishlistManager />)
    // ======================================================================
    function WishlistManager() {
        const catalog = useCatalogProducts();
        const [userId, setUserId] = useState(null);
        const [wishlistIds, setWishlistIds] = useState([]);
        const [drawerOpen, setDrawerOpen] = useState(false);

        // Keep latest wishlistIds accessible inside document-level click listener
        const wishlistIdsRef = useRef([]);
        wishlistIdsRef.current = wishlistIds;

        // 1. Track Supabase Auth session
        useEffect(() => {
            const client = window.supabaseClient;
            if (!client?.auth) return;

            client.auth.getSession().then(({ data }) => {
                setUserId(data.session?.user?.id || null);
            });

            const { data } = client.auth.onAuthStateChange((_event, session) => {
                setUserId(session?.user?.id || null);
            });

            return () => data?.subscription?.unsubscribe();
        }, []);

        // 2. Load wishlist rows from Supabase whenever userId changes
        useEffect(() => {
            let cancelled = false;

            if (!userId) {
                setWishlistIds([]);
                return;
            }

            const client = window.supabaseClient;
            if (!client) return;

            client
                .from('wishlists')
                .select('product_id')
                .eq('user_id', userId)
                .then(({ data, error }) => {
                    if (cancelled) return;
                    if (error) {
                        console.error('Failed to load Supabase wishlist:', error);
                        setWishlistIds([]);
                        return;
                    }
                    setWishlistIds((data || []).map((row) => String(row.product_id)));
                });

            return () => {
                cancelled = true;
            };
        }, [userId]);

        // 3. Sync heart button active states & header counter badges in DOM
        useEffect(() => {
            document.querySelectorAll('.product-item').forEach((card) => {
                const id = card.getAttribute('data-id');
                const btn = card.querySelector('.wishlist-btn');
                if (!btn || !id) return;

                const isFav = wishlistIds.some((savedId) => String(savedId) === String(id));
                btn.classList.toggle('active', isFav);
                btn.classList.toggle('favorited', isFav);
            });

            document.querySelectorAll('.wishlist-counter').forEach((badge) => {
                badge.textContent = wishlistIds.length;
            });
        }, [wishlistIds]);

        // 4. Add or remove { user_id, product_id } in Supabase
        async function toggleWishlistItem(productId) {
            const client = window.supabaseClient;

            if (!userId || !client) {
                alert('Please sign in to save items to your wishlist.');
                return;
            }

            const targetId = String(productId);
            const exists = wishlistIdsRef.current.some((id) => String(id) === targetId);

            // Optimistically update UI immediately
            setWishlistIds((prev) =>
                exists
                    ? prev.filter((id) => String(id) !== targetId)
                    : [...prev, targetId]
            );

            if (exists) {
                const { error } = await client
                    .from('wishlists')
                    .delete()
                    .eq('user_id', userId)
                    .eq('product_id', targetId);

                if (error) {
                    console.error('Supabase wishlist delete failed:', error);
                    setWishlistIds((prev) => [...prev, targetId]); // Revert on failure
                }
            } else {
                const { error } = await client
                    .from('wishlists')
                    .upsert(
                        { user_id: userId, product_id: targetId },
                        { onConflict: 'user_id,product_id' }
                    );

                if (error) {
                    console.error('Supabase wishlist insert failed:', error);
                    setWishlistIds((prev) => prev.filter((id) => String(id) !== targetId)); // Revert on failure
                }
            }
        }

        // 5. Delegate clicks on .wishlist-btn hearts & #wishlist-icon / .wishlist-trigger
        useEffect(() => {
            function handleGlobalClick(event) {
                const heartBtn = event.target.closest('.wishlist-btn');
                if (heartBtn) {
                    event.preventDefault();
                    event.stopPropagation();

                    const card = heartBtn.closest('.product-item');
                    const productId = card?.getAttribute('data-id') || heartBtn.getAttribute('data-id');
                    if (productId) {
                        toggleWishlistItem(productId);
                    }
                    return;
                }

                const openTrigger = event.target.closest('#wishlist-icon, .wishlist-trigger');
                if (openTrigger) {
                    event.preventDefault();
                    setDrawerOpen(true);
                }
            }

            document.addEventListener('click', handleGlobalClick);
            return () => document.removeEventListener('click', handleGlobalClick);
        }, [userId]);

            const savedProducts = useMemo(() => {
            return catalog.filter((p) =>
              wishlistIds.some((id) => String(id) === String(p.id))
          );
        }, [wishlistIds, catalog]);

        window.isProductInWishlist = (productId) =>
            wishlistIds.some((id) => String(id) === String(productId));

        if (!drawerOpen) return null;

        return e(
            'div',
            {
                className: 'wishlist-drawer-backdrop',
                onClick: (ev) => {
                    if (ev.target === ev.currentTarget) setDrawerOpen(false);
                }
            },
            e(
                'aside',
                { className: 'wishlist-drawer-panel' },
                e(
                    'div',
                    { className: 'wishlist-drawer-header' },
                    e('h3', null, `My Wishlist (${savedProducts.length})`),
                    e(
                        'button',
                        {
                            type: 'button',
                            className: 'wishlist-drawer-close',
                            onClick: () => setDrawerOpen(false)
                        },
                        '×'
                    )
                ),
                savedProducts.length === 0
                    ? e(
                          'div',
                          { className: 'wishlist-empty-state' },
                          e('p', null, 'Your wishlist is empty.'),
                          e(
                              'small',
                              null,
                              userId
                                  ? 'Click the heart icon on any sneaker to save it to your account.'
                                  : 'Sign in to view and save items to your wishlist.'
                          )
                      )
                    : e(
                          'div',
                          { className: 'wishlist-items-list' },
                          savedProducts.map((product) => {
                              const img = getProductThumbnail(product);

                              return e(
                                  'div',
                                  { key: product.id, className: 'wishlist-item-card' },
                                  e('img', {
                                      src: img,
                                      alt: product.name,
                                      onClick: () => {
                                          window.location.href = getProductDetailUrl(product.id);
                                      }
                                  }),
                                  e(
                                      'div',
                                      { className: 'wishlist-item-info' },
                                      e('span', { className: 'wishlist-item-brand' }, product.brand),
                                      e(
                                          'h4',
                                          {
                                              onClick: () => {
                                                  window.location.href = getProductDetailUrl(product.id);
                                              }
                                          },
                                          product.name
                                      ),
                                      e('strong', null, pesoFormatter.format(product.price)),
                                      e(
                                          'div',
                                          { className: 'wishlist-item-actions' },
                                          e(
                                              'button',
                                              {
                                                  type: 'button',
                                                  className: 'wishlist-view-btn',
                                                  onClick: () => {
                                                      window.location.href = getProductDetailUrl(product.id);
                                                  }
                                              },
                                              'Select Size'
                                          ),
                                          e(
                                              'button',
                                              {
                                                  type: 'button',
                                                  className: 'wishlist-remove-btn',
                                                  onClick: () => toggleWishlistItem(product.id)
                                              },
                                              'Remove'
                                          )
                                      )
                                  )
                              );
                          })
                      )
            )
        );
    }

    // ======================================================================
    // 3. MOUNT REACT ROOTS ON PAGE LOAD
    // ======================================================================
    document.addEventListener('DOMContentLoaded', () => {
        if (!window.React || !window.ReactDOM) {
            console.error('React 18 CDN scripts must be loaded before store-react-widgets.js');
            return;
        }

        // Mount Live Search into existing .header-search container
        const searchHost = document.querySelector('.header-search');
        if (searchHost) {
            ReactDOM.createRoot(searchHost).render(e(LiveSearchBar));
        }

        // Mount Wishlist Manager & Slide-Out Drawer
        const wishlistHost = document.createElement('div');
        wishlistHost.id = 'react-wishlist-root';
        document.body.appendChild(wishlistHost);
        ReactDOM.createRoot(wishlistHost).render(e(WishlistManager));
    });
})();