class IncludeHtml extends HTMLElement {
    // Shared cache for all instances
    static cache = new Map();

    static get observedAttributes() {
        return ['src', 'loading', 'error'];
    }

    connectedCallback() {
        this.load();
    }

    attributeChangedCallback(name, oldValue, newValue) {
        if (oldValue !== newValue && name === 'src') {
            this.load();
        }
    }

    getContent(type) {
        // 1. Try slot first (read from a preserved reference, see _slotContent)
        const slotContent = this._slotContent?.[type];
        if (slotContent) {
            return slotContent;
        }
        // 2. Fall back to attribute
        const attrContent = this.getAttribute(type);
        if (attrContent) {
            return attrContent;
        }
        // 3. Default
        if (type === 'loading') {
            return 'Loading...';
        }
        if (type === 'error') {
            return `<div style="color:red;">Failed to load content</div>`;
        }
        return '';
    }

    // Capture slotted content BEFORE we overwrite innerHTML
    _captureSlots() {
        if (this._slotContent) return; // already captured
        this._slotContent = {};
        for (const type of ['loading', 'error']) {
            const el = this.querySelector(`[slot="${type}"]`);
            console.log(el)
            if (el) {
                this._slotContent[type] = el.innerHTML;
            }
        }
    }

    async load() {
        const src = this.getAttribute('src');
        if (!src) return;

        // Capture slotted content first, then show loading state
        this._captureSlots();
        this.innerHTML = this.getContent('loading');

        try {
            let html;

            // Check cache first (fixed: use the `src` variable, not the string 'src')
            if (IncludeHtml.cache.has(src)) {
                html = IncludeHtml.cache.get(src);
            } else {
                const response = await fetch(src);
                if (!response.ok) {
                    // Throw a tagged error so the catch block knows it already dispatched
                    const err = new Error(`HTTP Error: ${response.status}`);
                    err.alreadyDispatched = true;
                    err.status = response.status;
                    throw err;
                }
                html = await response.text();

                // Save to cache
                IncludeHtml.cache.set(src, html);
            }

            this.innerHTML = html;
            this.dispatchEvent(new CustomEvent('include-html-loaded', {
                detail: { src },
                bubbles: true
            }));
        } catch (error) {
            // Only dispatch once (HTTP errors already dispatched above)
            if (!error.alreadyDispatched) {
                this.dispatchEvent(new CustomEvent('include-html-error', {
                    detail: {
                        error: `Error loading html from ${src}`,
                        status: error.status ?? null,
                        cause: error
                    },
                    bubbles: true
                }));
            }
            console.error(error);
            this.innerHTML = this.getContent('error');
        }
    }
}

customElements.define('include-html', IncludeHtml);