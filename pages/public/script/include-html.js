class IncludeHtml extends HTMLElement {
    static cache = new Map();

    static get observedAttributes() {
        return ['src', 'loading', 'error'];
    }

    connectedCallback() {
        if (!this._loadToken) this.load();   // avoid double-load with attributeChangedCallback
    }

    attributeChangedCallback(name, oldValue, newValue) {
        if (oldValue !== newValue && name === 'src' && this.isConnected) {
            this.load();
        }
    }

    _captureSlots() {
        if (this._slotContent) return;
        this._slotContent = {};
        for (const type of ['loading', 'error']) {
            const el = this.querySelector(`[slot="${type}"]`);
            if (el) this._slotContent[type] = el.innerHTML;
        }
    }

    getContent(type) {
        // 1. Captured slot content (survives innerHTML overwrite)
        const slotContent = this._slotContent?.[type];
        if (slotContent) return slotContent;

        // 2. Attribute
        const attrContent = this.getAttribute(type);
        if (attrContent) return attrContent;

        // 3. Defaults
        if (type === 'loading') return 'Loading...';
        if (type === 'error')   return `<div style="color:red;">Failed to load content</div>`;
        return '';
    }

    async load() {
        const src = this.getAttribute('src');
        if (!src) return;

        const token = (this._loadToken = (this._loadToken || 0) + 1);

        this._captureSlots();                       // ← capture BEFORE overwrite
        this.innerHTML = this.getContent('loading');

        try {
            let html;

            if (IncludeHtml.cache.has(src)) {
                html = IncludeHtml.cache.get(src);
            } else {
                const response = await fetch(src);
                if (!response.ok) {
                    const err = new Error(`HTTP Error: ${response.status}`);
                    err.alreadyDispatched = true;
                    err.status = response.status;
                    throw err;
                }
                html = await response.text();
                IncludeHtml.cache.set(src, html);
            }

            if (token !== this._loadToken) return;   // stale → discard

            this.innerHTML = html;
            this.dispatchEvent(new CustomEvent('include-html-loaded', {
                detail: { src },
                bubbles: true
            }));
        } catch (error) {
            if (token !== this._loadToken) return;   // stale → discard (fixes double error)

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