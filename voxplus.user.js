// ==UserScript==
// @name         Vox+ Market
// @namespace    voxiom
// @version      6.0.0
// @description  Vox+ chat commands, skin swapper, background changer + Advanced Inventory UI
// @author       JustADot
// @match        https://voxiom.io/*
// @match        https://historynotes.club/*
// @grant        GM_xmlhttpRequest
// @connect      voxiom.io
// @connect      historynotes.club
// @connect      api.mymemory.translated.net
// @connect      raw.githubusercontent.com
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';


    (function applyCustomFont() {
        const mount = () => {
            const head = document.head || document.documentElement;
            if (!head) return false;

            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = 'https://fonts.googleapis.com/css2?family=Stack+Sans+Notch:wght@300..800&display=swap';
            head.appendChild(link);

            const style = document.createElement('style');
            style.textContent = `
                * { font-family: 'Stack Sans Notch', system-ui, sans-serif !important; }
                h1, h2, h3, h4, h5, h6, strong { font-family: 'Stack Sans Notch', system-ui, sans-serif !important; }
            `;
            head.appendChild(style);
            return true;
        };

        if (!mount()) {
            document.addEventListener('DOMContentLoaded', mount, { once: true });
        }
    })();

    // =========================================================================
    // SECTION 2 — VOX+: State, constants, storage
    // =========================================================================

    let chatInput = null;
    let fadeTextEnabled = true;
    let welcomeShown = false;
    const MYTHIC_ORANGE = '#ff7700';
    const FETCH_DELAY_MS = 200;

    const DOMAINS = ['https://voxiom.io', 'https://historynotes.club'];

    const IGNORED_KEY = 'voxplus_ignored_users';
    let ignoredUsers = new Set(JSON.parse(localStorage.getItem(IGNORED_KEY) || '[]').map(n => n.toLowerCase()));
    const NOTES_KEY  = 'voxplus_user_notes';
    const ALERT_KEY  = 'voxplus_alert_keywords';
    const THEME_KEY  = 'voxplus_theme';

    let userNotes     = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}');
    let alertKeywords = JSON.parse(localStorage.getItem(ALERT_KEY) || '[]');
    if (!Array.isArray(alertKeywords)) alertKeywords = [];
    alertKeywords = alertKeywords.map(v => String(v).toLowerCase()).filter(Boolean);

    const profileCache = new Map();
    const PROFILE_CACHE_TTL_MS = 60 * 1000;

    function saveIgnored() { localStorage.setItem(IGNORED_KEY, JSON.stringify([...ignoredUsers])); }
    function saveNotes()   { localStorage.setItem(NOTES_KEY,   JSON.stringify(userNotes)); }
    function saveAlerts()  { localStorage.setItem(ALERT_KEY,   JSON.stringify(alertKeywords)); }

    // =========================================================================
    // SECTION 3 — VOX+: Theme system
    // =========================================================================

    const BG_KEY = 'voxplus_custom_background';
    let customBgUrl = localStorage.getItem(BG_KEY) || '';

    const THEME_PRESETS = {
        default: { panelBg: 'rgba(20,20,35,0.98)', panelBorder: '#555',    accent: '#ff8800', text: '#ddd',    highlightBg: 'rgba(255,136,0,0.2)',   highlightBorder: '#ff8800' },
        neon:    { panelBg: 'rgba(5,18,20,0.98)',   panelBorder: '#00e8ff', accent: '#00e8ff', text: '#d7feff', highlightBg: 'rgba(0,232,255,0.22)',   highlightBorder: '#00e8ff' },
        ember:   { panelBg: 'rgba(28,12,6,0.98)',   panelBorder: '#ff6b1a', accent: '#ff6b1a', text: '#ffe1c7', highlightBg: 'rgba(255,107,26,0.22)',  highlightBorder: '#ff6b1a' },
        mono:    { panelBg: 'rgba(22,22,22,0.98)',  panelBorder: '#bbbbbb', accent: '#e6e6e6', text: '#f2f2f2', highlightBg: 'rgba(230,230,230,0.2)',  highlightBorder: '#f2f2f2' }
    };

    let currentTheme = localStorage.getItem(THEME_KEY) || 'default';
    if (!THEME_PRESETS[currentTheme]) currentTheme = 'default';

    let commandSuggestBox    = null;
    let commandMatches       = [];
    let commandSelectionIndex = 0;
    let commandLastQuery     = '';
    let snapshotCard         = null;
    let snapshotHideTimer    = null;

    function getTheme() { return THEME_PRESETS[currentTheme] || THEME_PRESETS.default; }

    function applyTheme(themeName) {
        if (!THEME_PRESETS[themeName]) return false;
        currentTheme = themeName;
        localStorage.setItem(THEME_KEY, themeName);

        let style = document.getElementById('vox-theme-style');
        if (!style) {
            style = document.createElement('style');
            style.id = 'vox-theme-style';
            (document.head || document.documentElement).appendChild(style);
        }
        const theme = getTheme();
        style.textContent = `
            #vox-bg-panel, #vox-cmd-suggest, #vox-snapshot-card {
                background: ${theme.panelBg} !important;
                border: 1px solid ${theme.panelBorder} !important;
                color: ${theme.text} !important;
            }
            #vox-cmd-suggest .vox-cmd-item { border-bottom: 1px solid rgba(255,255,255,0.08) !important; }
            #vox-cmd-suggest .vox-cmd-item.active { background: ${theme.highlightBg} !important; color: ${theme.accent} !important; }
            .vox-alert-hit  { background: ${theme.highlightBg} !important; border-left: 3px solid ${theme.highlightBorder} !important; padding-left: 6px !important; }
            .vox-note-hit   { outline: 1px dashed ${theme.accent} !important; outline-offset: 1px !important; }
        `;
        return true;
    }

    function applyBackground(url) {
        let style = document.getElementById('vox-bg-style');
        if (!style) {
            style = document.createElement('style');
            style.id = 'vox-bg-style';
            (document.head || document.documentElement).appendChild(style);
        }
        if (url) {
            style.textContent = `.bNczYf { background: url(${url}) !important; background-size: cover !important; filter: grayscale(100%) blur(5px); padding: 10px; margin: -10px; min-height: 100vh; }`;
            localStorage.setItem(BG_KEY, url);
        } else {
            style.textContent = '';
            localStorage.removeItem(BG_KEY);
        }
    }

    if (customBgUrl) applyBackground(customBgUrl);
    applyTheme(currentTheme);

    // =========================================================================
    // SECTION 4 — VOX+: Background panel
    // =========================================================================

    function createBackgroundPanel() {
        if (document.getElementById('vox-bg-panel')) return;

        const panel = document.createElement('div');
        panel.id = 'vox-bg-panel';
        panel.style.cssText = `
            position: fixed; top: 60px; right: 16px; z-index: 9999999;
            background: rgba(20,20,35,0.98); border: 1px solid #555;
            border-radius: 8px; padding: 16px; width: 340px; color: #ddd;
            box-shadow: 0 6px 24px rgba(0,0,0,0.7); font-family: 'Stack Sans Notch', sans-serif;
        `;
        panel.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                <strong>Change Background</strong>
                <span style="cursor:pointer;font-size:1.4em;color:#aaa;" onclick="this.parentElement.parentElement.remove()">×</span>
            </div>
            <input type="text" id="bg-url-input" placeholder="Paste image URL..." value="${customBgUrl}"
                   style="width:100%;padding:10px;margin-bottom:12px;background:#1e1e2e;border:1px solid #555;color:#eee;border-radius:6px;font-size:14px;">
            <div style="display:flex;gap:12px;">
                <button id="apply-bg-btn" style="flex:1;padding:10px;background:#ff8800;color:black;border:none;border-radius:6px;cursor:pointer;font-weight:bold;">Apply</button>
                <button id="reset-bg-btn" style="flex:1;padding:10px;background:#444;color:#ddd;border:none;border-radius:6px;cursor:pointer;">Reset</button>
            </div>
            <div style="margin-top:16px;font-size:0.85em;color:#999;">Use direct image links (jpg / png / webp)</div>
        `;
        document.body.appendChild(panel);

        document.getElementById('apply-bg-btn').onclick = () => {
            const url = document.getElementById('bg-url-input').value.trim();
            if (url) { applyBackground(url); addRainbowMessage('[Vox+] Background applied'); }
            else addRainbowMessage('[Vox+] Enter a valid image URL');
        };
        document.getElementById('reset-bg-btn').onclick = () => {
            document.getElementById('bg-url-input').value = '';
            applyBackground('');
            addRainbowMessage('[Vox+] Background reset');
        };
    }

    // =========================================================================
    // SECTION 5 — VOX+: Skin swapper
    // =========================================================================

    const originalSkinURLs = {
        default:  'https://voxiom.io/package/cb1d14c1ff0efb6a282b.png',
        ruby:     'https://voxiom.io/package/aef55bdd0c3c3c3734f8.png',
        sapphire: 'https://voxiom.io/package/ecca1227c2e0406be225.png'
    };

    const defaultColors = {
        default:  { head: '#24b44d', body: '#ee1c23' },
        ruby:     { head: '#ffffff', body: '#ee1c23' },
        sapphire: { head: '#ffffff', body: '#1919ff' }
    };

    const savedColors = {
        default:  { head: localStorage.getItem('defaultHeadColor')  || defaultColors.default.head,  body: localStorage.getItem('defaultBodyColor')  || defaultColors.default.body  },
        ruby:     { head: localStorage.getItem('rubyHeadColor')     || defaultColors.ruby.head,     body: localStorage.getItem('rubyBodyColor')     || defaultColors.ruby.body     },
        sapphire: { head: localStorage.getItem('sapphireHeadColor') || defaultColors.sapphire.head, body: localStorage.getItem('sapphireBodyColor') || defaultColors.sapphire.body },
    };

    const swapperContainer = document.createElement('div');
    swapperContainer.style.cssText = 'position:absolute;top:10px;right:10px;padding:12px;background:#141414;display:none;flex-direction:column;border:1px solid #555555;font-family:"Stack Sans Notch",sans-serif;color:white;z-index:9999;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,0.5);min-width:240px;';

    const swapTitle = document.createElement('span');
    swapTitle.textContent = 'Skin Swapper';
    swapTitle.style.cssText = 'font-size:18px;font-weight:bold;margin-bottom:12px;text-align:center;display:block;';
    swapperContainer.appendChild(swapTitle);

    const swapInfo = document.createElement('span');
    swapInfo.textContent = 'Head — Body colors (client-side only)';
    swapInfo.style.cssText = 'font-size:13px;margin-bottom:12px;opacity:0.8;text-align:center;display:block;';
    swapperContainer.appendChild(swapInfo);

    function createColorPicker(savedColor, storageKey) {
        const picker = document.createElement('input');
        picker.type = 'color';
        picker.value = savedColor;
        picker.style.cssText = 'width:45px;height:35px;border:none;border-radius:4px;cursor:pointer;';
        picker.addEventListener('input', () => localStorage.setItem(storageKey, picker.value));
        return picker;
    }

    ['default', 'ruby', 'sapphire'].forEach((skin) => {
        const wrapper = document.createElement('div');
        wrapper.style.cssText = 'display:flex;align-items:center;justify-content:center;margin-bottom:10px;';
        const headPicker = createColorPicker(savedColors[skin].head, `${skin}HeadColor`);
        const bodyPicker = createColorPicker(savedColors[skin].body, `${skin}BodyColor`);
        bodyPicker.style.marginLeft = '8px';
        const label = document.createElement('span');
        label.textContent = `${skin.charAt(0).toUpperCase() + skin.slice(1)} skin`;
        label.style.cssText = 'margin-left:12px;font-size:14px;';
        wrapper.appendChild(headPicker);
        wrapper.appendChild(bodyPicker);
        wrapper.appendChild(label);
        swapperContainer.appendChild(wrapper);
    });

    const toggleWrapper = document.createElement('div');
    toggleWrapper.style.cssText = 'display:flex;align-items:center;justify-content:center;margin-top:10px;';
    const toggleCheckbox = document.createElement('input');
    toggleCheckbox.type = 'checkbox';
    toggleCheckbox.checked = localStorage.getItem('useSkinSwapper') !== 'false';
    toggleCheckbox.style.marginRight = '8px';
    toggleCheckbox.addEventListener('change', () => localStorage.setItem('useSkinSwapper', toggleCheckbox.checked));
    const toggleLabel = document.createElement('span');
    toggleLabel.textContent = 'Enable Skin Swapper';
    toggleLabel.style.fontSize = '14px';
    toggleWrapper.appendChild(toggleCheckbox);
    toggleWrapper.appendChild(toggleLabel);
    swapperContainer.appendChild(toggleWrapper);

    const swapHint = document.createElement('div');
    swapHint.textContent = 'Right Shift to toggle';
    swapHint.style.cssText = 'font-size:11px;opacity:0.6;text-align:center;margin-top:12px;';
    swapperContainer.appendChild(swapHint);

    function appendSwapperUI() {
        if (document.body) document.body.appendChild(swapperContainer);
        else setTimeout(appendSwapperUI, 100);
    }
    appendSwapperUI();

    let rightShiftPressed = false;
    document.addEventListener('keydown', (e) => {
        if (e.code === 'ShiftRight' && !rightShiftPressed) {
            rightShiftPressed = true;
            e.preventDefault();
            swapperContainer.style.display =
                (swapperContainer.style.display === 'none' || swapperContainer.style.display === '') ? 'flex' : 'none';
        }
    });
    document.addEventListener('keyup', (e) => { if (e.code === 'ShiftRight') rightShiftPressed = false; });

    if (window.WebGLRenderingContext) {
        const originalTexImage2D = WebGLRenderingContext.prototype.texImage2D;
        WebGLRenderingContext.prototype.texImage2D = function (...args) {
            const enabled = localStorage.getItem('useSkinSwapper') !== 'false';
            const source  = args[5];
            if (!enabled || !(source instanceof HTMLImageElement)) return originalTexImage2D.apply(this, args);
            const skinMap = {
                [originalSkinURLs.default]:  { head: localStorage.getItem('defaultHeadColor')  || defaultColors.default.head,  body: localStorage.getItem('defaultBodyColor')  || defaultColors.default.body  },
                [originalSkinURLs.ruby]:     { head: localStorage.getItem('rubyHeadColor')     || defaultColors.ruby.head,     body: localStorage.getItem('rubyBodyColor')     || defaultColors.ruby.body     },
                [originalSkinURLs.sapphire]: { head: localStorage.getItem('sapphireHeadColor') || defaultColors.sapphire.head, body: localStorage.getItem('sapphireBodyColor') || defaultColors.sapphire.body },
            };
            if (skinMap[source.src]) {
                const { head, body } = skinMap[source.src];
                return originalTexImage2D.call(this, args[0], args[1], args[2], args[3], args[4], createGradientTexture(head, body));
            }
            return originalTexImage2D.apply(this, args);
        };
    }

    function createGradientTexture(headColor, bodyColor) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 512;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = bodyColor;
        ctx.fillRect(0, 0, 512, 512);
        ctx.fillStyle = headColor;
        ctx.fillRect(0, 0, 512 * 0.4, 512 * 0.4);
        const legW = 512 / 8, legH = 512 / 4;
        ctx.fillStyle = bodyColor;
        ctx.fillRect(legW, legH * 3, legW * 2, legH);
        ctx.fillRect(legW * 3, legH * 3, legW * 2, legH);
        return canvas;
    }

    // =========================================================================
    // SECTION 6 — VOX+: Chat helpers, translation, profile fetching
    // =========================================================================

    function addRainbowMessage(text) {
        const scrollDiv = getMessageContainer();
        if (!scrollDiv) return;
        const fake = document.createElement('div');
        fake.className = 'sc-wkwDy gTfPhn';
        fake.innerHTML = `<span style="font-weight:bold; white-space: pre-wrap;">${text}</span>`;
        scrollDiv.appendChild(fake);
        scrollDiv.scrollTop = scrollDiv.scrollHeight;
        const span = fake.querySelector('span');
        if (fadeTextEnabled) {
            let hue = 0;
            const interval = setInterval(() => { hue = (hue + 3) % 360; span.style.color = `hsl(${hue}, 100%, 50%)`; }, 40);
            setTimeout(() => clearInterval(interval), 15000);
        } else {
            span.style.color = MYTHIC_ORANGE;
        }
    }

    function setNativeValue(el, value) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    }

    const LANG_MAP = {
        spanish: 'es', es: 'es', french: 'fr', fr: 'fr', german: 'de', de: 'de',
        arabic: 'ar', ar: 'ar', russian: 'ru', ru: 'ru', turkish: 'tr', tr: 'tr',
        italian: 'it', it: 'it', portuguese: 'pt', pt: 'pt', japanese: 'ja', ja: 'ja',
        korean: 'ko', ko: 'ko', chinese: 'zh', zh: 'zh'
    };

    function cleanUsername(name) {
        if (!name) return '';
        return name.replace(/\s*\[[^\]]+\]\s*$/, '').trim().toLowerCase();
    }

    function calcKDR(k, d) { return d > 0 ? (k / d).toFixed(2) : k > 0 ? '∞' : '0.00'; }

    function translateText(lang, text, callback) {
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|${lang}`;
        GM_xmlhttpRequest({
            method: 'GET', url,
            onload: (res) => {
                try { callback(JSON.parse(res.responseText).responseData?.translatedText || null); }
                catch { callback(null); }
            },
            onerror: () => callback(null)
        });
    }

    function fetchPlayerProfile(user) {
        const key = cleanUsername(user);
        const cached = profileCache.get(key);
        if (cached && Date.now() - cached.ts < PROFILE_CACHE_TTL_MS) return Promise.resolve(cached.data);
        return new Promise((resolve) => {
            const baseUrl = DOMAINS[Math.floor(Date.now() / 1000) % DOMAINS.length];
            GM_xmlhttpRequest({
                method: 'POST', url: `${baseUrl}/profile/player/${encodeURIComponent(user)}`,
                headers: { 'Content-Type': 'application/json' }, data: '{}', timeout: 8000,
                onload: (res) => {
                    try {
                        if (res.status !== 200) throw new Error('Bad status');
                        const j = JSON.parse(res.responseText);
                        if (!j.success || !j.data) throw new Error('No data');
                        profileCache.set(key, { ts: Date.now(), data: j.data });
                        resolve(j.data);
                    } catch { resolve(null); }
                },
                onerror:   () => resolve(null),
                ontimeout: () => resolve(null)
            });
        });
    }

    function fetchPlayerData(user, cmd = 'gemma') {
        return fetchPlayerProfile(user).then((p) => {
            if (!p) return { user, gems: -1, display: `${user}: failed to load` };
            if (cmd === 'gemma') {
                const gems = p.gems != null ? p.gems : -1;
                return { user, gems, display: `${user}: ${gems >= 0 ? `${gems.toLocaleString()} gems` : 'gems unavailable'}` };
            }
            if (cmd === 'kdr') {
                const br  = p.br  ? calcKDR(p.br.total_kills,  p.br.total_deaths)  : 'N/A';
                const ctg = p.ctg ? calcKDR(p.ctg.total_kills, p.ctg.total_deaths) : 'N/A';
                return { user, display: `${user} | BR: ${br} | CTG: ${ctg}` };
            }
            return { user, gems: -1, display: `${user}: unsupported command` };
        });
    }

    const delay = ms => new Promise(r => setTimeout(r, ms));

    function beepAlert() {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        try {
            const ctx  = new Ctx();
            const osc  = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.value = 880;
            gain.gain.setValueAtTime(0.0001, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.08,    ctx.currentTime + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.0001,  ctx.currentTime + 0.16);
            osc.connect(gain).connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.17);
            setTimeout(() => ctx.close(), 250);
        } catch { /* ignore audio errors */ }
    }

    function getMessageContainer() {
        return document.querySelector('div[style*="overflow: scroll"]') ||
               document.querySelector('.sc-eoHXOn > div') ||
               document.querySelector('div[class*="chat-messages"]');
    }

    function extractMessageText(fullText) { return fullText.replace(/^.*?:\s*/, '').trim().toLowerCase(); }
    function matchAlertKeyword(fullText)  { const msg = extractMessageText(fullText); return alertKeywords.find((kw) => msg.includes(kw)) || ''; }

    // =========================================================================
    // SECTION 7 — VOX+: Snapshot hover card
    // =========================================================================

    function ensureSnapshotCard() {
        if (snapshotCard && document.body.contains(snapshotCard)) return snapshotCard;
        snapshotCard = document.createElement('div');
        snapshotCard.id = 'vox-snapshot-card';
        snapshotCard.style.cssText = `
            position: fixed; z-index: 10000000; display: none; min-width: 220px;
            max-width: 320px; padding: 10px 12px; border-radius: 8px;
            pointer-events: none; box-shadow: 0 8px 26px rgba(0,0,0,0.5);
            font-size: 13px; line-height: 1.4;
        `;
        document.body.appendChild(snapshotCard);
        return snapshotCard;
    }

    function renderSnapshot(user, profile) {
        const note = userNotes[cleanUsername(user)];
        if (!profile) return `<strong>${user}</strong><br><span style="opacity:0.8">Profile unavailable</span>${note ? `<br><span style="opacity:0.9">Note: ${note}</span>` : ''}`;
        const gems = profile.gems != null ? Number(profile.gems).toLocaleString() : 'N/A';
        const br   = profile.br  ? calcKDR(profile.br.total_kills,  profile.br.total_deaths)  : 'N/A';
        const ctg  = profile.ctg ? calcKDR(profile.ctg.total_kills, profile.ctg.total_deaths) : 'N/A';
        return `<strong>${user}</strong><br>Gems: ${gems}<br>BR KDR: ${br}<br>CTG KDR: ${ctg}${note ? `<br><span style="opacity:0.9">Note: ${note}</span>` : ''}`;
    }

    function attachSnapshotHover(node, username) {
        if (!username || node.dataset.voxSnapshotBound === 'yes') return;
        node.dataset.voxSnapshotBound = 'yes';
        node.addEventListener('mouseenter', async (e) => {
            const card = ensureSnapshotCard();
            if (snapshotHideTimer) clearTimeout(snapshotHideTimer);
            card.style.left = `${Math.min(e.clientX + 14, window.innerWidth - 340)}px`;
            card.style.top  = `${Math.min(e.clientY + 14, window.innerHeight - 180)}px`;
            card.innerHTML  = `<strong>${username}</strong><br><span style="opacity:0.8">Loading...</span>`;
            card.style.display = 'block';
            const profile = await fetchPlayerProfile(username);
            if (card.style.display === 'none') return;
            card.innerHTML = renderSnapshot(username, profile);
        });
        node.addEventListener('mousemove', (e) => {
            const card = ensureSnapshotCard();
            if (card.style.display === 'none') return;
            card.style.left = `${Math.min(e.clientX + 14, window.innerWidth - 340)}px`;
            card.style.top  = `${Math.min(e.clientY + 14, window.innerHeight - 180)}px`;
        });
        node.addEventListener('mouseleave', () => {
            const card = ensureSnapshotCard();
            snapshotHideTimer = setTimeout(() => { card.style.display = 'none'; }, 120);
        });
    }

    // =========================================================================
    // SECTION 8 — VOX+: Command autocomplete
    // =========================================================================

    function getCommandList() {
        return [
            { cmd: '!help',                         desc: 'show command help' },
            { cmd: '!translate <lang> <text>',       desc: 'translate and send' },
            { cmd: '!gemma <username>',              desc: 'show gems' },
            { cmd: '!kdr <username>',                desc: 'show BR/CTG KDR' },
            { cmd: '!gemall',                        desc: 'leaderboard gems scan' },
            { cmd: '!notes <username> <note>',       desc: 'set a private note' },
            { cmd: '!notes <username>',              desc: 'show note for user' },
            { cmd: '!notes del <username>',          desc: 'delete a note' },
            { cmd: '!notes list',                    desc: 'list all notes' },
            { cmd: '!alert add <keyword>',           desc: 'add chat keyword alert' },
            { cmd: '!alert remove <keyword>',        desc: 'remove alert keyword' },
            { cmd: '!alert list',                    desc: 'list alert keywords' },
            { cmd: '!alert clear',                   desc: 'remove all alerts' },
            { cmd: '!theme <default|neon|ember|mono>', desc: 'switch theme preset' },
            { cmd: '!theme list',                    desc: 'list presets' },
            { cmd: '!commands',                      desc: 'print command list' },
            { cmd: '!ignore <username>',             desc: 'block user messages' },
            { cmd: '!unignore <username>',           desc: 'remove block' },
            { cmd: '!fade text on/off',              desc: 'toggle rainbow' },
            { cmd: '!clicktranslate on/off',         desc: 'toggle click-to-translate' }
        ];
    }

    function getCommandInsertText(def) {
        const base = def.cmd.split(' <')[0];
        return def.cmd.includes(' <') ? `${base} ` : base;
    }

    function ensureCommandSuggest() {
        if (commandSuggestBox && document.body.contains(commandSuggestBox)) return commandSuggestBox;
        if (!document.body) return null;
        commandSuggestBox = document.createElement('div');
        commandSuggestBox.id = 'vox-cmd-suggest';
        commandSuggestBox.style.cssText = `
            position: fixed; z-index: 10000001; display: none; width: 300px;
            max-height: 170px; overflow-y: auto; border-radius: 8px;
            box-shadow: 0 6px 24px rgba(0,0,0,0.55); font-size: 12px;
        `;
        commandSuggestBox.addEventListener('wheel', (e) => {
            if (!commandMatches.length) return;
            e.preventDefault();
            if (e.deltaY > 0) commandSelectionIndex = Math.min(commandSelectionIndex + 1, commandMatches.length - 1);
            else              commandSelectionIndex = Math.max(commandSelectionIndex - 1, 0);
            renderCommandSuggest();
        }, { passive: false });
        document.body.appendChild(commandSuggestBox);
        return commandSuggestBox;
    }

    function hideCommandSuggest() {
        const box = ensureCommandSuggest();
        if (!box) return;
        box.style.display = 'none';
        commandMatches = [];
        commandSelectionIndex = 0;
        commandLastQuery = '';
    }

    function renderCommandSuggest() {
        const box = ensureCommandSuggest();
        if (!box || !chatInput || !commandMatches.length) { hideCommandSuggest(); return; }
        const inputRect = chatInput.getBoundingClientRect();
        const width = Math.min(Math.max(inputRect.width, 240), 360);
        box.style.width  = `${width}px`;
        box.style.left   = `${inputRect.left}px`;
        box.style.top    = `${Math.max(8, inputRect.top - 178)}px`;
        box.style.display = 'block';
        box.innerHTML = commandMatches.map((item, idx) =>
            `<div class="vox-cmd-item ${idx === commandSelectionIndex ? 'active' : ''}" data-vox-cmd="${idx}" style="padding:6px 8px;cursor:pointer;">
                <strong>${item.cmd}</strong>
                <div style="opacity:0.75">${item.desc}</div>
            </div>`
        ).join('');
        box.querySelectorAll('[data-vox-cmd]').forEach((el) => {
            el.onmouseenter = () => { commandSelectionIndex = Number(el.getAttribute('data-vox-cmd')); renderCommandSuggest(); };
            el.onclick = () => {
                const selected = commandMatches[Number(el.getAttribute('data-vox-cmd'))];
                if (!selected || !chatInput) return;
                setNativeValue(chatInput, getCommandInsertText(selected));
                chatInput.focus();
                hideCommandSuggest();
            };
        });
        const active = box.querySelector('.vox-cmd-item.active');
        if (active) active.scrollIntoView({ block: 'nearest' });
    }

    function updateCommandSuggest() {
        if (!chatInput) return;
        const query = (chatInput.value || '').trim().toLowerCase();
        if (!query.startsWith('!')) { hideCommandSuggest(); commandLastQuery = ''; return; }
        if (query !== commandLastQuery) { commandSelectionIndex = 0; commandLastQuery = query; }
        const all = getCommandList();
        const prefix = all.filter((c) =>  c.cmd.toLowerCase().startsWith(query));
        const fuzzy  = all.filter((c) => !c.cmd.toLowerCase().startsWith(query) && c.cmd.toLowerCase().includes(query));
        commandMatches = [...prefix, ...fuzzy].slice(0, 8);
        if (!commandMatches.length) { hideCommandSuggest(); return; }
        if (commandSelectionIndex >= commandMatches.length) commandSelectionIndex = 0;
        renderCommandSuggest();
    }

    // =========================================================================
    // SECTION 9 — VOX+: Command handlers
    // =========================================================================

    function showHelp() {
        addRainbowMessage(
`Vox+ commands:
  !help                → this menu
  !commands            → print command list
  !translate <lang> <text> → translate & send
  !gemma <username>    → player's gems
  !kdr <username>      → BR & CTG KDR
  !gemall              → leaderboard gems
  !notes <user> <text> → save private note
  !notes list          → list notes
  !notes del <user>    → delete note
  !alert add <word>    → keyword alert
  !alert list/clear    → manage alerts
  !theme <preset>      → default/neon/ember/mono
  !ignore <username>   → show "(blocked message)" — click to toggle
  !unignore <username> → stop blocking
  !ignore list         → show ignored
  !ignore clear        → unblock everyone
  !fade text on / off  → toggle rainbow
  !clicktranslate on/off → toggle click-to-translate

Press Ctrl → background changer
Right Shift → skin swapper
Type ! in chat → small command hints (Arrow Up/Down + Tab)
Click any message to translate to English`
        );
    }

    function handleCommand(msgRaw) {
        const lower = msgRaw.toLowerCase().trim();

        if (lower === '!help') { showHelp(); return true; }

        if (lower === '!commands') {
            addRainbowMessage('[Vox+] Commands: ' + getCommandList().map(c => c.cmd).join(' | '));
            return true;
        }

        if (lower.startsWith('!theme ')) {
            const arg = lower.slice(7).trim();
            if (arg === 'list') { addRainbowMessage('[Vox+] Themes: ' + Object.keys(THEME_PRESETS).join(', ')); return true; }
            if (!applyTheme(arg)) { addRainbowMessage('[Vox+] Unknown theme. Use !theme list'); return true; }
            addRainbowMessage(`[Vox+] Theme set to ${arg}`);
            return true;
        }

        if (lower.startsWith('!notes ')) {
            const arg = msgRaw.slice(7).trim();
            if (!arg) return addRainbowMessage('[Vox+] Usage: !notes <user> <text> | <user> | list | del <user>'), true;
            if (arg.toLowerCase() === 'list') {
                const entries = Object.entries(userNotes);
                if (!entries.length) return addRainbowMessage('[Vox+] No saved notes.'), true;
                addRainbowMessage('[Vox+] Notes: ' + entries.map(([u, n]) => `${u}: ${n}`).join(' | '));
                return true;
            }
            if (arg.toLowerCase().startsWith('del ')) {
                const target = cleanUsername(arg.slice(4).trim());
                if (!target) return addRainbowMessage('[Vox+] Usage: !notes del <user>'), true;
                if (userNotes[target]) { delete userNotes[target]; saveNotes(); addRainbowMessage(`[Vox+] Note deleted for ${target}`); }
                else addRainbowMessage(`[Vox+] No note for ${target}`);
                return true;
            }
            const firstSpace = arg.indexOf(' ');
            if (firstSpace === -1) {
                const target = cleanUsername(arg);
                if (!target) return addRainbowMessage('[Vox+] Invalid username.'), true;
                const note = userNotes[target];
                addRainbowMessage(note ? `[Vox+] Note for ${target}: ${note}` : `[Vox+] No note for ${target}`);
                return true;
            }
            const target   = cleanUsername(arg.slice(0, firstSpace));
            const noteText = arg.slice(firstSpace + 1).trim();
            if (!target || !noteText) return addRainbowMessage('[Vox+] Usage: !notes <user> <text>'), true;
            userNotes[target] = noteText.slice(0, 180);
            saveNotes();
            addRainbowMessage(`[Vox+] Note saved for ${target}`);
            return true;
        }

        if (lower.startsWith('!alert ')) {
            const argRaw = msgRaw.slice(7).trim();
            const arg    = argRaw.toLowerCase();
            if (!arg) return addRainbowMessage('[Vox+] Usage: !alert add/remove/list/clear ...'), true;
            if (arg === 'list') {
                addRainbowMessage(!alertKeywords.length ? '[Vox+] No alert keywords.' : '[Vox+] Alert keywords: ' + alertKeywords.join(', '));
                return true;
            }
            if (arg === 'clear') { alertKeywords = []; saveAlerts(); addRainbowMessage('[Vox+] Cleared alert keywords'); return true; }
            if (arg.startsWith('add ')) {
                const kw = argRaw.slice(4).trim().toLowerCase();
                if (!kw) return addRainbowMessage('[Vox+] Usage: !alert add <keyword>'), true;
                if (!alertKeywords.includes(kw)) { alertKeywords.push(kw); saveAlerts(); }
                addRainbowMessage(`[Vox+] Alert added: ${kw}`);
                return true;
            }
            if (arg.startsWith('remove ')) {
                const kw     = argRaw.slice(7).trim().toLowerCase();
                if (!kw) return addRainbowMessage('[Vox+] Usage: !alert remove <keyword>'), true;
                const before = alertKeywords.length;
                alertKeywords = alertKeywords.filter(v => v !== kw);
                saveAlerts();
                addRainbowMessage(before === alertKeywords.length ? `[Vox+] Not found: ${kw}` : `[Vox+] Alert removed: ${kw}`);
                return true;
            }
            addRainbowMessage('[Vox+] Usage: !alert add/remove/list/clear ...');
            return true;
        }

        if (lower === '!fade text off') { fadeTextEnabled = false; addRainbowMessage('[Vox+] Rainbow fade → OFF'); return true; }
        if (lower === '!fade text on')  { fadeTextEnabled = true;  addRainbowMessage('[Vox+] Rainbow fade → ON');  return true; }
        if (lower === '!clicktranslate on')  { localStorage.setItem('clickTranslateEnabled', 'true');  addRainbowMessage('[Vox+] Click-to-translate → ON');  return true; }
        if (lower === '!clicktranslate off') { localStorage.setItem('clickTranslateEnabled', 'false'); addRainbowMessage('[Vox+] Click-to-translate → OFF'); return true; }

        if (lower.startsWith('!ignore ')) {
            const arg = msgRaw.slice(8).trim();
            if (!arg) return addRainbowMessage('[Vox+] Usage: !ignore <username> | list | clear'), true;
            if (arg.toLowerCase() === 'list') {
                addRainbowMessage(ignoredUsers.size === 0 ? '[Vox+] No one ignored.' : '[Vox+] Ignored: ' + [...ignoredUsers].join(', '));
                return true;
            }
            if (arg.toLowerCase() === 'clear') { ignoredUsers.clear(); saveIgnored(); addRainbowMessage('[Vox+] Cleared ignore list.'); return true; }
            const target = cleanUsername(arg);
            if (!target) return addRainbowMessage('[Vox+] Invalid username.'), true;
            if (ignoredUsers.has(target)) { addRainbowMessage(`[Vox+] ${target} already ignored.`); }
            else { ignoredUsers.add(target); saveIgnored(); addRainbowMessage(`[Vox+] Ignoring ${target} — messages show as "(blocked message)"`); }
            return true;
        }

        if (lower.startsWith('!unignore ')) {
            const arg = msgRaw.slice(10).trim();
            if (!arg) return addRainbowMessage('[Vox+] Usage: !unignore <username>'), true;
            const target = cleanUsername(arg);
            if (ignoredUsers.delete(target)) { saveIgnored(); addRainbowMessage(`[Vox+] Stopped ignoring ${target}`); }
            else addRainbowMessage(`[Vox+] ${target} not ignored.`);
            return true;
        }

        if (lower.startsWith('!translate ')) {
            const parts    = msgRaw.split(' ');
            const langInput = parts[1]?.toLowerCase();
            const text     = parts.slice(2).join(' ');
            const lang     = LANG_MAP[langInput];
            if (!lang || !text) return addRainbowMessage('[Vox+] Usage: !translate spanish Hello'), true;
            addRainbowMessage(`[Vox+] Translating to ${langInput}...`);
            translateText(lang, text, translated => {
                if (!translated) return addRainbowMessage('[Vox+] Translation failed');
                setNativeValue(chatInput, translated);
                chatInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            });
            return true;
        }

        let cmd = null, userPart = '';
        if (lower.startsWith('!gemma')) { cmd = 'gemma'; userPart = msgRaw.slice(6).trim(); }
        else if (lower.startsWith('!kdr')) { cmd = 'kdr'; userPart = msgRaw.slice(4).trim(); }
        if (cmd) {
            if (!userPart) return addRainbowMessage(`[Vox+] Usage: !${cmd} <username>`), true;
            addRainbowMessage(`Fetching ${cmd.toUpperCase()} for ${userPart.split(' ')[0]}...`);
            fetchPlayerData(userPart.split(' ')[0], cmd).then(r => addRainbowMessage(r.display));
            return true;
        }

        if (lower === '!gemall') {
            const tdElements = document.querySelectorAll('td.sc-evQXBP.jVTQus');
            let usernames = [...new Set(
                Array.from(tdElements)
                    .map(td => cleanUsername(td.textContent.trim()))
                    .filter(u => u && !u.includes('#'))
            )];
            if (!usernames.length) return addRainbowMessage('[Vox+] No valid usernames found'), true;
            addRainbowMessage(`[Vox+] Fetching gems for ${usernames.length} players...`);

            let progressDiv, progressSpan, barSpan;
            const createProgress = () => {
                const scrollDiv = getMessageContainer();
                if (!scrollDiv) return;
                progressDiv = document.createElement('div');
                progressDiv.className = 'sc-wkwDy gTfPhn';
                progressDiv.innerHTML = `<span style="font-weight:bold;color:${MYTHIC_ORANGE}">Progress: <span id="vox-progress">0 / ${usernames.length}</span> <span id="vox-pct">(0%)</span> <span id="vox-bar">[${' '.repeat(30)}]</span></span>`;
                scrollDiv.appendChild(progressDiv);
                scrollDiv.scrollTop = scrollDiv.scrollHeight;
                progressSpan = progressDiv.querySelector('#vox-progress');
                barSpan      = progressDiv.querySelector('#vox-bar');
            };

            const updateProgress = current => {
                if (!progressSpan) return;
                const pct    = Math.round((current / usernames.length) * 100);
                const filled = Math.floor((current / usernames.length) * 30);
                progressSpan.textContent = `${current} / ${usernames.length}`;
                progressDiv.querySelector('#vox-pct').textContent = `(${pct}%)`;
                barSpan.textContent = `[${'█'.repeat(filled)}${'░'.repeat(30 - filled)}]`;
            };

            createProgress();
            updateProgress(0);

            (async () => {
                const results = [];
                for (let i = 0; i < usernames.length; i++) {
                    results.push(await fetchPlayerData(usernames[i], 'gemma'));
                    updateProgress(i + 1);
                    if (i < usernames.length - 1) await delay(FETCH_DELAY_MS);
                }
                results.sort((a, b) => b.gems - a.gems || a.user.localeCompare(b.user));
                const totalGems = results.reduce((sum, r) => sum + (r.gems >= 0 ? r.gems : 0), 0);
                const win = window.open('', '_blank');
                if (!win) return addRainbowMessage('[Vox+] Popup blocked');
                win.document.write(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Vox+ GemAll</title>
<style>body{background:#0f0f15;color:#e0e0ff;font-family:system-ui,sans-serif;margin:0;padding:30px;line-height:1.6}h1{color:${MYTHIC_ORANGE};margin-bottom:8px}.subtitle{color:#aaa;margin-bottom:24px}.total{font-size:1.2em;margin-bottom:32px;color:#88ff88}.player-list{list-style:none;padding:0}.player{background:#1a1a25;padding:14px 18px;margin-bottom:10px;border-radius:8px;border-left:4px solid #444;display:flex;justify-content:space-between;align-items:center}.rank{font-weight:bold;min-width:40px;color:#aaa}.top-1{color:#ffd700}.top-2{color:#c0c0c0}.top-3{color:#cd7f32}.failed{color:#ff5555;font-style:italic}.footer{margin-top:40px;color:#666;font-size:0.9em;text-align:center}</style>
</head><body><h1>Vox+ GemAll Results</h1><div class="subtitle">${results.length} players • ${new Date().toLocaleString()}</div><div class="total">Total gems: <strong>${totalGems.toLocaleString()}</strong></div><ul class="player-list">
${results.map((r, i) => { const rk = i + 1; const rc = rk === 1 ? 'top-1' : rk === 2 ? 'top-2' : rk === 3 ? 'top-3' : ''; return `<li class="player ${r.gems < 0 ? 'failed' : ''}"><span><span class="rank ${rc}">#${rk}</span> ${r.display}</span></li>`; }).join('')}
</ul><div class="footer">Generated by Vox+ v6.0</div></body></html>`);
                win.document.close();
                addRainbowMessage('[Vox+] GemAll done — results opened');
            })();
            return true;
        }

        return false;
    }

    // =========================================================================
    // SECTION 10 — VOX+: Click-to-translate injection
    // =========================================================================

    function injectClickTranslate() {
        const script = document.createElement('script');
        script.textContent = `
        (function() {
            const languageNames = {
                "ja":"japanese","ko":"korean","zh-CN":"chinese (simplified)","zh-TW":"chinese (traditional)",
                "fr":"french","de":"german","es":"spanish","ru":"russian","ar":"arabic",
                "it":"italian","pt":"portuguese","nl":"dutch","tr":"turkish","pl":"polish",
                "id":"indonesian","th":"thai","vi":"vietnamese","hi":"hindi","sv":"swedish","tl":"tagalog"
            };
            const targetSelector = '.sc-wkwDy > span:last-child';
            async function detectAndTranslate(text) {
                const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=' + encodeURIComponent(text);
                try {
                    const data = await (await fetch(url)).json();
                    return { translatedText: data[0].map(i=>i[0]).join(''), language: data[2] || 'Unknown' };
                } catch { return null; }
            }
            function makeClickable(element) {
                if (localStorage.getItem('clickTranslateEnabled') === 'false') return;
                if (element.dataset.clickableTranslation === 'true') return;
                if (window.getComputedStyle(element).color !== 'rgb(255, 255, 255)') return;
                element.dataset.originalText = element.textContent.trim();
                element.dataset.clickableTranslation = 'true';
                element.dataset.isTranslated = 'false';
                element.style.cursor = 'pointer';
                element.title = 'Click to translate to English';
                element.addEventListener('click', function(e) {
                    e.stopPropagation();
                    if (element.dataset.isTranslated === 'true') {
                        element.innerHTML = element.dataset.originalText;
                        element.dataset.isTranslated = 'false';
                        element.title = 'Click to translate to English';
                    } else {
                        const loading = document.createElement('span');
                        loading.style.color = '#87CEFA';
                        loading.textContent = ' (translating...)';
                        element.appendChild(loading);
                        detectAndTranslate(element.dataset.originalText).then(result => {
                            if (result && result.translatedText) {
                                const lang = languageNames[result.language] || 'unknown';
                                element.innerHTML = result.translatedText + ' <span style="color:#B0B0B0;">(translated from ' + lang + ')</span>';
                                element.dataset.isTranslated = 'true';
                                element.title = 'Click to view original';
                            } else {
                                element.innerHTML = element.dataset.originalText + ' <span style="color:#ff5555;">(translation failed)</span>';
                                setTimeout(() => { element.innerHTML = element.dataset.originalText; }, 2000);
                            }
                        });
                    }
                });
            }
            new MutationObserver(mutations => {
                mutations.forEach(m => m.addedNodes.forEach(node => {
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        const t = node.querySelector(targetSelector) || (node.matches(targetSelector) ? node : null);
                        if (t) makeClickable(t);
                    }
                }));
            }).observe(document.body, { childList: true, subtree: true });
            document.querySelectorAll(targetSelector).forEach(makeClickable);
        })();
        `;
        document.documentElement.appendChild(script);
        script.remove();
    }

    if (localStorage.getItem('clickTranslateEnabled') === null) {
        localStorage.setItem('clickTranslateEnabled', 'true');
    }

    // =========================================================================
    // SECTION 11 — VOX+: Chat input hook, message observer
    // =========================================================================

    function hookChatInput() {
        let attempts = 0;
        function tryHook() {
            attempts++;
            // If a previously-hooked input was removed from the DOM (SPA navigation),
            // clear it so we search again.
            if (chatInput && !document.body.contains(chatInput)) chatInput = null;

            // Only select the chat input specifically — maxlength="100" is the game's
            // chat box. Never use type="text" or autocomplete="off" as fallbacks; those
            // match search boxes and filter inputs on other pages and permanently lock
            // the wrong element in as the chat input.
            chatInput = document.querySelector('input.sc-dpAhYB.ipDvnq') ||
                        document.querySelector('input[maxlength="100"]');

            if (chatInput) {
                if (!welcomeShown) {
                    addRainbowMessage('[Vox+] v6.0.0 active — press Ctrl for background, Right Shift for skin swapper — type !help');
                    addRainbowMessage('[Vox+] Click any message to translate to English!');
                    welcomeShown = true;
                    setTimeout(() => {
                        injectClickTranslate();
                        if (startIgnoreObserver()) console.log('[Vox+] Ignore active');
                    }, 1500);
                }
                if (!chatInput.dataset.voxHooked) {
                    chatInput.dataset.voxHooked = 'true';
                    chatInput.addEventListener('keydown', e => {
                        if (e.key === 'ArrowDown' && commandMatches.length) { e.preventDefault(); commandSelectionIndex = Math.min(commandSelectionIndex + 1, commandMatches.length - 1); renderCommandSuggest(); return; }
                        if (e.key === 'ArrowUp'   && commandMatches.length) { e.preventDefault(); commandSelectionIndex = Math.max(commandSelectionIndex - 1, 0);                       renderCommandSuggest(); return; }
                        if (e.key === 'Tab'        && commandMatches.length) {
                            e.preventDefault();
                            const selected = commandMatches[commandSelectionIndex];
                            if (selected) { setNativeValue(chatInput, getCommandInsertText(selected)); updateCommandSuggest(); }
                            return;
                        }
                        if (e.key === 'Escape') { hideCommandSuggest(); return; }
                        if (e.key === 'Enter') {
                            const msg = chatInput.value.trim();
                            hideCommandSuggest();
                            if (msg && handleCommand(msg)) setNativeValue(chatInput, '');
                        }
                    });
                    chatInput.addEventListener('input', () => updateCommandSuggest());
                    chatInput.addEventListener('blur',  () => setTimeout(hideCommandSuggest, 120));
                }
                console.log('[Vox+] Chat input hooked after ' + attempts + ' attempts');
                return true;
            }
            if (attempts < 6000) setTimeout(tryHook, 1000);
            else console.warn('[Vox+] Failed to hook chat input after 6000 attempts');
            return false;
        }
        tryHook();
        // document.body is null at document-start — defer the observer until body exists
        const startObserver = () => {
            const observer = new MutationObserver(() => { if (!chatInput) tryHook(); });
            observer.observe(document.body, { childList: true, subtree: true });
        };
        if (document.body) startObserver();
        else document.addEventListener('DOMContentLoaded', startObserver, { once: true });
    }

    hookChatInput();

    function processMessageNode(node) {
        if (node.getAttribute && node.getAttribute('data-vox-processed') === 'yes') return;
        node.setAttribute('data-vox-processed', 'yes');
        const fullText = node.textContent.trim();

        let username = '';
        const match = fullText.match(/([^<\s]{2,30})<\d+>\s*:/);
        if (match && match[1]) username = cleanUsername(match[1]);
        if (!username) {
            const parts = fullText.split(/<\d+>/);
            if (parts.length > 1) {
                const lastWord = parts[0].trim().split(/\s+/).pop();
                if (lastWord && lastWord.length > 1 && !lastWord.includes(']')) username = cleanUsername(lastWord);
            }
        }

        if (username) {
            attachSnapshotHover(node, username);
            if (userNotes[username]) { node.classList.add('vox-note-hit'); node.title = `Note: ${userNotes[username]}`; }
        }

        if (!fullText.startsWith('[Vox+]')) {
            const matched = matchAlertKeyword(fullText);
            if (matched) { node.classList.add('vox-alert-hit'); beepAlert(); addRainbowMessage(`[Vox+] Alert hit: "${matched}"`); }
        }

        if (username && ignoredUsers.has(username)) {
            const originalHTML = node.innerHTML;
            node.setAttribute('data-vox-original', originalHTML);
            node.innerHTML = '<span style="color:#888;font-style:italic;">(blocked message)</span>';
            node.style.cssText += 'cursor:pointer;opacity:0.75;';
            let isRevealed = false;
            node.onclick = function () {
                isRevealed = !isRevealed;
                node.innerHTML = isRevealed ? (node.getAttribute('data-vox-original') || '') : '<span style="color:#888;font-style:italic;">(blocked message)</span>';
            };
        }
    }

    function startIgnoreObserver() {
        const container = getMessageContainer();
        if (!container) return false;
        container.querySelectorAll('div.sc-wkwDy.gTfPhn').forEach(processMessageNode);
        new MutationObserver(mutations => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.classList.contains('sc-wkwDy') && node.classList.contains('gTfPhn')) processMessageNode(node);
                    if (node.querySelectorAll) node.querySelectorAll('.sc-wkwDy.gTfPhn').forEach(processMessageNode);
                }
            }
        }).observe(container, { childList: true, subtree: true });
        console.log('[Vox+] Ignore observer active');
        return true;
    }

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Control') { createBackgroundPanel(); }
    });

    // =========================================================================
    // SECTION 12 — ADVANCED INVENTORY: Constants & utilities
    // =========================================================================

    const MARKET_JSON_URL =
        'https://raw.githubusercontent.com/robertpakalns/tricko-assets/main/voxiom/voxiomMarket.json';

    const RARITIES = {
        Common: '255, 255, 255', Noteworthy: '128, 156, 255', Precious: '180, 99, 255',
        Magnificent: '255, 84, 224', Extraordinary: '230, 126, 34', Covert: '255, 66, 101', Artifact: '255, 224, 99'
    };

    const creationTime = (date) => date ? new Date(date).toLocaleDateString('en-US') : '—';

    const timeLeft = (date) => {
        const units = { d: 86400000, h: 3600000, min: 60000, s: 1000 };
        let ms = new Date(date).getTime() - Date.now();
        if (ms <= 0) return 'expired';
        return Object.entries(units).map(([unit, val]) => { const uv = Math.floor(ms / val); ms %= val; return uv > 0 ? `${uv}${unit}` : null; }).filter(Boolean).slice(0, 2).join('') + ' left';
    };

    const createEl = (tag, attrs = {}, className = '', append = []) => {
        const el = document.createElement(tag);
        if (className) el.classList.add(className);
        for (const [k, v] of Object.entries(attrs)) {
            if (k === 'textContent') el.textContent = v;
            else el.setAttribute(k, v);
        }
        el.append(...append);
        return el;
    };

    const sessionFetch = async (url) => {
        const cached = sessionStorage.getItem(url);
        if (cached) return JSON.parse(cached);
        const res  = await fetch(url);
        const data = await res.json();
        sessionStorage.setItem(url, JSON.stringify(data));
        return data;
    };

    // =========================================================================
    // SECTION 13 — ADVANCED INVENTORY: IndexedDB skin-image cache
    // =========================================================================

    const openDB = (store) => new Promise((res, rej) => {
        const req = indexedDB.open('SkinCacheDB', 1);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(store))
                db.createObjectStore(store, { keyPath: 'key' }).createIndex('by_type', 'type');
        };
        req.onsuccess = (e) => res(e.target.result);
        req.onerror   = (e) => rej(e.target.error);
    });

    const getDBData = (db, store) => new Promise((res, rej) => {
        const req = db.transaction(store, 'readonly').objectStore(store).getAll();
        req.onsuccess = (e) => res(e.target.result);
        req.onerror   = (e) => rej(e.target.error);
    });

    const setDBData = (db, array, store) => new Promise((res, rej) => {
        const tx = db.transaction(store, 'readwrite');
        const os = tx.objectStore(store);
        for (const el of array) { const r = os.put(el); r.onerror = (e) => rej(e.target.error); }
        tx.oncomplete = () => res();
        tx.onerror    = () => rej(tx.error);
    });

    // =========================================================================
    // SECTION 14 — ADVANCED INVENTORY: Filter/sort logic
    // =========================================================================

    const inventoryFilter = (element, settings) =>
        (!settings.name     || element.name.toLowerCase().includes(settings.name.toLowerCase())) &&
        (!settings.id       || element.type.toString().includes(settings.id)) &&
        (settings.rotation  === '' || element.rotation === (settings.rotation === 'true')) &&
        (settings.model     === '' || element.model    === settings.model) &&
        (settings.rarity    === '' || element.rarity   === settings.rarity) &&
        (settings.equipped  === '' || (element.slot !== null) === (settings.equipped === 'true'));

    const inventorySort = (a, b, settings) => {
        switch (settings.sort) {
            case 'creation_a': return a.creation_time - b.creation_time;
            case 'creation_d': return b.creation_time - a.creation_time;
            case 'obtained_a': return a.obtained_time - b.obtained_time;
            case 'obtained_d': return b.obtained_time - a.obtained_time;
            case 'equipped_a': return a.equipped_time - b.equipped_time;
            case 'equipped_d': return b.equipped_time - a.equipped_time;
            default:           return 0;
        }
    };

    // =========================================================================
    // SECTION 15 — ADVANCED INVENTORY: Skin renderer hook
    // =========================================================================

    const installSkinRendererHook = () => {
        Object.defineProperty(Object.prototype, 'mark', {
            get() { return this._mark; },
            set(value) {
                this._mark = typeof value === 'function'
                    ? new Proxy(value, {
                        apply(target, thisArgs, args) {
                            const f = args[0] + '';
                            if (f.includes('generateSprayModel') && f.includes("document['createElement']('canvas')")) {
                                window.renderSkin = args[0];
                            }
                            return Reflect.apply(target, thisArgs, args);
                        }
                    })
                    : value;
            },
            configurable: true
        });
    };

    // =========================================================================
    // SECTION 16 — ADVANCED INVENTORY: Image URL resolution
    // =========================================================================

    const getItemImageURLs = async (dataArray, marketData) => {
        const store = 'skins';
        const db    = await openDB(store);
        const items = await getDBData(db, store);
        const cache = new Map(items.map((el) => [el.key, el.value]));
        const newEntries = [];
        const result     = {};

        for (const element of Array.from(dataArray)) {
            const item   = marketData.find(({ id }) => id === element.type);
            const key    = `${element.type}_${element.seed}`;
            const cached = cache.get(key);
            if (cached) { result[key] = cached; continue; }

            let url;
            try {
                if (item?.type === 'SPRAY') {
                    url = `${MARKET_JSON_URL.replace('voxiomMarket.json', '')}preview/${element.type}.webp`;
                } else if (typeof window.renderSkin === 'function') {
                    const generator = window.renderSkin([{ type: element.type, seed: element.seed }], {});
                    const img = await generator.next(await generator.next().value).value;
                    url = Object.values(img)[0];
                } else {
                    url = '';
                }
            } catch { url = ''; }
            newEntries.push({ key, value: url });
            result[key] = url;
        }
        if (newEntries.length > 0) await setDBData(db, newEntries, store);
        return result;
    };

    // =========================================================================
    // SECTION 17 — ADVANCED INVENTORY: CSS
    // =========================================================================

    const MODAL_CSS = `
#vxInvWrapper { display:none; position:fixed; inset:0; z-index:99999; }
#vxInvWrapper.open { display:block; }
#vxInvOverlay { width:100%;height:100%;background:rgba(0,0,0,.55);backdrop-filter:blur(12px);position:fixed;inset:0; }
#vxInvClose { cursor:pointer;position:absolute;top:0;right:0;font-size:1.6rem;margin:12px 16px;transition:.2s ease;z-index:2;user-select:none;line-height:1;opacity:.7; }
#vxInvClose:hover { opacity:1;transform:scale(1.15); }
#vxInvModal { font-family:system-ui,sans-serif;width:calc(100vw - 48px);max-width:1200px;height:calc(100vh - 64px);max-height:860px;border-radius:16px;background:linear-gradient(-30deg,rgba(0,0,20,.92) 0%,rgba(20,0,0,.92) 100%);font-size:13px;color:#fff;user-select:none;display:flex;flex-direction:column;position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);animation:vxHop .25s ease;overflow:hidden; }
#vxInvModal * { box-sizing:border-box; }
@keyframes vxHop { from{transform:translate(-50%,calc(-50% + 24px));opacity:0} to{transform:translate(-50%,-50%);opacity:1} }
#vxCount { font-size:10px;color:#666;white-space:pre;line-height:1.4;pointer-events:none;flex-shrink:0;margin-right:2px; }
#vxSelectMenu { padding:10px 12px 8px;display:flex;align-items:center;gap:6px;flex-shrink:0;flex-wrap:nowrap;border-bottom:1px solid rgba(255,255,255,.07);overflow:visible; }
#vxInventoryControls { display:flex;align-items:center;gap:6px;flex:1;flex-wrap:nowrap;min-width:0; }
.vxArrow { background:rgba(255,255,255,.1);width:30px;min-width:30px;height:30px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:.95rem;cursor:pointer;transition:.2s ease;flex-shrink:0; }
.vxArrow:hover { background:rgba(255,255,255,.18); }
.vxArrow.disabled { opacity:.25;cursor:not-allowed;pointer-events:none; }
.vxPill { height:30px;background:rgba(255,255,255,.1);cursor:pointer;padding:0 11px;border-radius:8px;line-height:30px;transition:.2s ease;white-space:nowrap;font-size:12px;flex-shrink:0; }
.vxPill:hover { background:rgba(255,255,255,.18); }
.vxPill.green { background:#3a9e3e; }
.vxPill.green:hover { background:#45b549; }
.vxDropdown { position:relative;flex-shrink:0; }
.vxDropdownSelected { height:30px;display:flex;align-items:center;padding:0 9px;cursor:pointer;border-radius:8px;background:rgba(255,255,255,.1);white-space:nowrap;transition:.2s ease;font-size:12px;gap:4px; }
.vxDropdownSelected::after { content:'▾';font-size:9px;opacity:.5;margin-left:1px; }
.vxDropdownSelected:hover { background:rgba(255,255,255,.18); }
.vxDropdownMenu { display:none;position:absolute;top:calc(100% + 4px);left:0;z-index:1000;min-width:100%;border-radius:8px;overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,.5); }
.vxDropdownMenu.active { display:block; }
.vxOption { padding:7px 12px;cursor:pointer;white-space:nowrap;font-size:12px;transition:background .15s; }
.vxOption:nth-child(even) { background:#3a3a3a; }
.vxOption:nth-child(odd)  { background:#2e2e2e; }
.vxOption:hover { background:#555; }
.vxToolSep { width:1px;height:20px;background:rgba(255,255,255,.12);flex-shrink:0; }
.vxTextInput { height:30px;background:rgba(255,255,255,.1);border:none;outline:none;color:#fff;padding:0 10px;border-radius:8px;transition:.2s ease;font-size:12px; }
.vxTextInput:hover,.vxTextInput:focus { background:rgba(255,255,255,.18); }
.vxTextInput::placeholder { color:#777; }
#vxInventoryCont { margin:0;padding:16px;flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));grid-auto-rows:min-content;gap:14px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.15) transparent; }
#vxInventoryCont::-webkit-scrollbar { width:6px; }
#vxInventoryCont::-webkit-scrollbar-track { background:transparent; }
#vxInventoryCont::-webkit-scrollbar-thumb { background:rgba(255,255,255,.15);border-radius:3px; }
.vxImgBlock { position:relative;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);transition:transform .2s ease,border-color .2s ease;overflow:visible;padding-bottom:56px; }
.vxImgBlock:hover { transform:translateY(-3px);border-color:rgba(255,255,255,.18); }
.vxImgBlock.skin-exclusive { background:linear-gradient(60deg,rgba(255,255,255,.12),rgba(255,255,255,.06));border-color:rgba(255,255,255,.25); }
.vxImgCont { width:100%;padding:12px 12px 8px;display:flex;flex-direction:column;align-items:center;position:relative; }
.vxItemImg { width:100%;aspect-ratio:1;object-fit:contain;display:block; }
.vxItemName { width:100%;text-align:center;font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:6px;color:#e8e8e8; }
.vxItemMeta { position:absolute;bottom:0;left:0;right:0;padding:0 10px 10px;display:flex;flex-direction:column;gap:3px; }
.vxMetaRow { display:flex;justify-content:space-between;align-items:center;font-size:10px;line-height:1.3; }
.vxMetaLabel { color:#666;font-size:9px;text-transform:uppercase;letter-spacing:.03em; }
.vxMetaValue { color:#ccc;font-size:10px; }
.vxMetaValue.seed { color:#aac8ff;font-weight:600; }
.vxMetaValue.obtained { color:#88bbff; }
.vxMetaValue.created  { color:#999; }
.vxItemEquipped { position:absolute;top:10px;right:10px;width:9px;height:9px;border-radius:50%; }
.vxRarityLine { position:absolute;bottom:0;left:0;right:0;height:3px;border-radius:0 0 12px 12px;border:none;margin:0; }
#vxFloatTip { display:none;position:absolute;background:#0d0d18;border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:10px 14px;font-size:11px;white-space:nowrap;z-index:999999;line-height:1.9;pointer-events:none;box-shadow:0 8px 28px rgba(0,0,0,.8);color:#fff; }
.vxSkinLabel { width:100%;position:absolute;bottom:0;left:0;text-align:center;font-size:.8rem;color:#aaa;pointer-events:none;display:flex;align-items:center;justify-content:center;gap:4px;padding:4px 0; }
.vxGemIcon { height:11px; }
.vxiomSkinsButton { background:#646464;display:flex;align-items:center;padding:10px;margin-right:20px;cursor:pointer;border-radius:8px;font-size:inherit;color:inherit;transition:background .2s;user-select:none;white-space:nowrap;flex-shrink:0;font-family:inherit; }
.vxiomSkinsButton:hover { background:#7a7a7a; }
`;

    // =========================================================================
    // SECTION 18 — ADVANCED INVENTORY: Modal HTML builder
    // =========================================================================

    const buildModal = () => {
        const wrapper = document.createElement('div');
        wrapper.id = 'vxInvWrapper';
        wrapper.innerHTML = `
            <div id="vxInvOverlay"></div>
            <div id="vxInvModal">
                <div id="vxFloatTip"></div>
                <span id="vxInvClose">✕</span>
                <div id="vxSelectMenu">
                    <div id="vxLeft" class="vxArrow">◄</div>
                    <div id="vxCount"></div>
                    <div id="vxInventoryControls">
                        <div class="vxDropdown" data-setting="model">
                            <div class="vxDropdownSelected">All Items</div>
                            <div class="vxDropdownMenu">
                                <div class="vxOption" data-value="">All Items</div>
                                <div class="vxOption" data-value="CAR">Combat AR</div>
                                <div class="vxOption" data-value="TAR">Tactical AR</div>
                                <div class="vxOption" data-value="SAR">Surge AR</div>
                                <div class="vxOption" data-value="EAR">Elite AR</div>
                                <div class="vxOption" data-value="BSG">Burst Shotgun</div>
                                <div class="vxOption" data-value="LSMG">Light SMG</div>
                                <div class="vxOption" data-value="CSMG">Compact SMG</div>
                                <div class="vxOption" data-value="LSR">Light Sniper</div>
                                <div class="vxOption" data-value="HSR">Heavy Sniper</div>
                                <div class="vxOption" data-value="SP">Strike Pistol</div>
                                <div class="vxOption" data-value="MP">Magnum Pistol</div>
                                <div class="vxOption" data-value="S">Shovel</div>
                                <div class="vxOption" data-value="SPRAY">Spray</div>
                            </div>
                        </div>
                        <div class="vxDropdown" data-setting="rarity">
                            <div class="vxDropdownSelected">All Rarities</div>
                            <div class="vxDropdownMenu">
                                <div class="vxOption" data-value="">All Rarities</div>
                                <div class="vxOption" data-value="Common">Common</div>
                                <div class="vxOption" data-value="Noteworthy">Noteworthy</div>
                                <div class="vxOption" data-value="Precious">Precious</div>
                                <div class="vxOption" data-value="Magnificent">Magnificent</div>
                                <div class="vxOption" data-value="Extraordinary">Extraordinary</div>
                                <div class="vxOption" data-value="Covert">Covert</div>
                                <div class="vxOption" data-value="Artifact">Artifact</div>
                            </div>
                        </div>
                        <div class="vxDropdown" data-setting="rotation">
                            <div class="vxDropdownSelected">Rotation: all</div>
                            <div class="vxDropdownMenu">
                                <div class="vxOption" data-value="">Rotation: all</div>
                                <div class="vxOption" data-value="true">Rotation: yes</div>
                                <div class="vxOption" data-value="false">Rotation: no</div>
                            </div>
                        </div>
                        <div class="vxDropdown" data-setting="equipped">
                            <div class="vxDropdownSelected">Equipped: all</div>
                            <div class="vxDropdownMenu">
                                <div class="vxOption" data-value="">Equipped: all</div>
                                <div class="vxOption" data-value="true">Equipped: yes</div>
                                <div class="vxOption" data-value="false">Equipped: no</div>
                            </div>
                        </div>
                        <div class="vxDropdown" data-setting="sort">
                            <div class="vxDropdownSelected">Default sort</div>
                            <div class="vxDropdownMenu">
                                <div class="vxOption" data-value="default">Default sort</div>
                                <div class="vxOption" data-value="creation_d">Created: newest</div>
                                <div class="vxOption" data-value="creation_a">Created: oldest</div>
                                <div class="vxOption" data-value="obtained_d">Obtained: newest</div>
                                <div class="vxOption" data-value="obtained_a">Obtained: oldest</div>
                                <div class="vxOption" data-value="equipped_d">Equipped: newest</div>
                                <div class="vxOption" data-value="equipped_a">Equipped: oldest</div>
                            </div>
                        </div>
                        <div class="vxToolSep"></div>
                        <input id="vxNameFilter" class="vxTextInput" type="text"    placeholder="Name…"  style="width:130px">
                        <input id="vxIdFilter"   class="vxTextInput" type="number"  placeholder="ID…" min="1" max="9999" style="width:70px">
                        <div id="vxApply"   class="vxPill green">Apply</div>
                        <div id="vxClear"   class="vxPill green">Clear</div>
                        <div id="vxExport"  class="vxPill green">Export</div>
                        <div id="vxPagePng" class="vxPill green">Page PNG</div>
                        <div id="vxAllPng"  class="vxPill green">All PNG</div>
                    </div>
                    <div id="vxRight" class="vxArrow">►</div>
                </div>
                <div id="vxInventoryCont"></div>
            </div>
        `;
        return wrapper;
    };

    // =========================================================================
    // SECTION 19 — ADVANCED INVENTORY: AdvancedInventory class
    // =========================================================================

    class AdvancedInventory {
        constructor() {
            this.data        = null;
            this.marketData  = null;
            this.currentPage = 0;
            this.itemsPerPage = 18;
            this.settings    = this._loadSettings();
            this._wrapper    = null;
        }

        _loadSettings() {
            try { return JSON.parse(sessionStorage.getItem('vxSkinSettings')) || this._defaultSettings(); }
            catch { return this._defaultSettings(); }
        }
        _defaultSettings() { return { name: '', id: '', rotation: '', model: '', rarity: '', equipped: '', sort: 'default' }; }
        _saveSettings()    { sessionStorage.setItem('vxSkinSettings', JSON.stringify(this.settings)); }

        mount() {
            const style = document.createElement('style');
            style.textContent = MODAL_CSS;
            document.head.appendChild(style);
            this._wrapper = buildModal();
            document.body.appendChild(this._wrapper);
            this._bindControls();
            this._syncDropdownsToSettings();
        }

        _syncDropdownsToSettings() {
            for (const dd of this._wrapper.querySelectorAll('.vxDropdown')) {
                const key = dd.dataset.setting;
                const val = this.settings[key] ?? '';
                const opt = dd.querySelector(`.vxOption[data-value="${val}"]`);
                if (opt) dd.querySelector('.vxDropdownSelected').textContent = opt.textContent;
            }
            const nameEl = this._wrapper.querySelector('#vxNameFilter');
            const idEl   = this._wrapper.querySelector('#vxIdFilter');
            if (nameEl) nameEl.value = this.settings.name || '';
            if (idEl)   idEl.value   = this.settings.id   || '';
        }

        _bindControls() {
            const w = this._wrapper;
            w.querySelector('#vxInvClose').addEventListener('click',   () => this.close());
            w.querySelector('#vxInvOverlay').addEventListener('click', () => this.close());

            for (const dd of w.querySelectorAll('.vxDropdown')) {
                const selected = dd.querySelector('.vxDropdownSelected');
                const menu     = dd.querySelector('.vxDropdownMenu');
                const key      = dd.dataset.setting;
                selected.addEventListener('click', (e) => {
                    e.stopPropagation();
                    for (const m of w.querySelectorAll('.vxDropdownMenu.active')) if (m !== menu) m.classList.remove('active');
                    menu.classList.toggle('active');
                });
                for (const opt of dd.querySelectorAll('.vxOption')) {
                    opt.addEventListener('click', async () => {
                        selected.textContent = opt.textContent;
                        this.settings[key]   = opt.dataset.value;
                        menu.classList.remove('active');
                        this.currentPage = 0;
                        await this.renderPage();
                    });
                }
            }

            document.addEventListener('click', () => {
                for (const m of w.querySelectorAll('.vxDropdownMenu.active')) m.classList.remove('active');
            });

            w.querySelector('#vxNameFilter').addEventListener('input', async (e) => { this.settings.name = e.target.value; this.currentPage = 0; await this.renderPage(); });
            w.querySelector('#vxIdFilter').addEventListener('input',   async (e) => { this.settings.id   = e.target.value; this.currentPage = 0; await this.renderPage(); });

            w.querySelector('#vxLeft').addEventListener('click',  async () => { if (this.currentPage === 0) return; this.currentPage--; await this.renderPage(); });
            w.querySelector('#vxRight').addEventListener('click', async () => { this.currentPage++; await this.renderPage(); });

            w.querySelector('#vxApply').addEventListener('click', () => { this._saveSettings(); window.location.reload(); });
            w.querySelector('#vxClear').addEventListener('click', () => { sessionStorage.removeItem('vxSkinSettings'); window.location.reload(); });

            w.querySelector('#vxExport').addEventListener('click',  () => this._exportPNG());
            w.querySelector('#vxPagePng').addEventListener('click', () => window._vxSavePageSkins && window._vxSavePageSkins('inventory'));
            w.querySelector('#vxAllPng').addEventListener('click',  () => window._vxSaveAllSkins  && window._vxSaveAllSkins());
        }

        open()  { this._wrapper.classList.add('open');    this.currentPage = 0; this.renderPage(); }
        close() { this._wrapper.classList.remove('open'); }

        _filteredSorted() {
            if (!this.data?.data) return [];
            return [...this.data.data].filter((el) => inventoryFilter(el, this.settings)).sort((a, b) => inventorySort(a, b, this.settings));
        }

        async renderPage() {
            console.log('[VoxInv] renderPage called — this.data:', this.data ? 'SET (' + this.data.data?.length + ' items)' : 'NULL', '| this.marketData:', this.marketData ? 'SET' : 'NULL');
            if (!this.data) {
                console.warn('[VoxInv] renderPage bailing: this.data is null (fetch intercept never fired or failed)');
                return;
            }
            if (!this.marketData) {
                try { this.marketData = await sessionFetch(MARKET_JSON_URL); }
                catch { return; }
            }
            const cont    = this._wrapper.querySelector('#vxInventoryCont');
            const countEl = this._wrapper.querySelector('#vxCount');
            cont.innerHTML = '';

            const all        = this._filteredSorted();
            const totalPages = Math.max(1, Math.ceil(all.length / this.itemsPerPage));
            this.currentPage = Math.min(this.currentPage, totalPages - 1);
            const slice      = all.slice(this.currentPage * this.itemsPerPage, (this.currentPage + 1) * this.itemsPerPage);

            countEl.textContent = `Page: ${this.currentPage + 1}/${totalPages}\nFiltered: ${all.length}\nTotal: ${this.data.data.length}`;
            this._wrapper.querySelector('#vxLeft').classList.toggle('disabled',  this.currentPage === 0);
            this._wrapper.querySelector('#vxRight').classList.toggle('disabled', this.currentPage + 1 >= totalPages);

            const cardMap = new Map();
            for (const el of slice) {
                const imgEl = this._renderCard(cont, el, '');
                cardMap.set(`${el.type}_${el.seed}`, imgEl);
            }

            const waitForRenderer = () => new Promise((resolve) => {
                if (typeof window.renderSkin === 'function') return resolve();
                const start = Date.now();
                const poll  = setInterval(() => {
                    if (typeof window.renderSkin === 'function' || Date.now() - start > 10000) { clearInterval(poll); resolve(); }
                }, 200);
            });

            waitForRenderer().then(async () => {
                if (!cont.isConnected || cont.innerHTML === '') return;
                try {
                    const urls = await getItemImageURLs(slice, this.marketData);
                    for (const el of slice) {
                        const imgEl = cardMap.get(`${el.type}_${el.seed}`);
                        if (imgEl) imgEl.src = urls[`${el.type}_${el.seed}`] || '';
                    }
                } catch { /* silent */ }
            });
        }

        _renderCard(container, el, imgSrc) {
            const r            = RARITIES[el.rarity] || '255,255,255';
            const equippedDate = el.equipped_time ? creationTime(el.equipped_time) : '—';
            const img          = createEl('img', { src: imgSrc, alt: el.name || '' }, 'vxItemImg');
            const name         = createEl('div', {}, 'vxItemName', [el.name || 'Unknown']);
            const equippedDot  = createEl('div', { style: `background:${el.slot != null ? 'gold' : 'transparent'}` }, 'vxItemEquipped');
            const imgCont      = createEl('div', {}, 'vxImgCont', [name, img, equippedDot]);

            const makeRow = (label, value, valueClass) => {
                const lEl = createEl('span', {}, 'vxMetaLabel', [label]);
                const vEl = createEl('span', {}, 'vxMetaValue', [value]);
                if (valueClass) vEl.classList.add(valueClass);
                return createEl('div', {}, 'vxMetaRow', [lEl, vEl]);
            };
            const meta = createEl('div', {}, 'vxItemMeta', [
                makeRow('Seed',     String(el.seed ?? '—'),         'seed'),
                makeRow('ID',       '#' + el.type,                  ''),
                makeRow('Created',  creationTime(el.creation_time), 'created'),
                makeRow('Obtained', creationTime(el.obtained_time), 'obtained'),
            ]);
            const line = createEl('hr', { style: `background:linear-gradient(90deg,rgba(${r},.5) 0%,rgb(${r}) 50%,rgba(${r},.5) 100%)` }, 'vxRarityLine');

            const tipHTML =
                '<b>' + (el.name || 'Unknown') + '</b><br>' +
                'Rarity: ' + (el.rarity || '—') + '<br>' +
                'Type: '   + (el.model  || '—') + '<br>' +
                'Seed: <b>' + (el.seed ?? '—') + '</b><br>' +
                'ID: #' + el.type + '<br>' +
                'Created: ' + creationTime(el.creation_time) + '<br>' +
                'Obtained: ' + creationTime(el.obtained_time) + '<br>' +
                'Equipped: ' + equippedDate +
                (el.slot != null ? '<br>Slot: ' + el.slot : '');

            const block = createEl('div', {}, 'vxImgBlock', [imgCont, meta, line]);

            block.addEventListener('mouseenter', () => {
                const tip = document.getElementById('vxFloatTip');
                if (!tip) return;
                const br = block.getBoundingClientRect();
                tip.innerHTML = tipHTML;
                tip.style.visibility = 'hidden';
                tip.style.display    = 'block';
                tip.style.left       = '-9999px';
                tip.style.top        = '-9999px';
                requestAnimationFrame(() => {
                    const tw     = tip.offsetWidth;
                    const th     = tip.offsetHeight;
                    const margin = 6;
                    const modal  = document.getElementById('vxInvModal');
                    const mb     = modal ? modal.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth };
                    let left = (br.left - mb.left) + br.width / 2 - tw / 2;
                    left = Math.max(margin, Math.min(left, mb.width - tw - margin));
                    const cardTop    = br.top    - mb.top;
                    const cardBottom = br.bottom - mb.top;
                    const top = (cardTop - th - margin >= margin) ? cardTop - th - margin : cardBottom + margin;
                    tip.style.left       = left + 'px';
                    tip.style.top        = top  + 'px';
                    tip.style.visibility = 'visible';
                });
            });
            block.addEventListener('mouseleave', () => {
                const tip = document.getElementById('vxFloatTip');
                if (tip) { tip.style.display = 'none'; tip.style.visibility = 'hidden'; }
            });

            if (!el.seed) {
                block.classList.add('skin-exclusive');
                block.title = 'Unique item given directly by the developer — not from crates.';
            }
            container.appendChild(block);
            return img;
        }

        async _exportPNG() {
            if (!this.data || !this.marketData) return;
            const exportedData = this._filteredSorted();
            const urls         = await getItemImageURLs(exportedData, this.marketData);
            const SIZE = 256;
            const cols = Math.ceil(Math.sqrt(exportedData.length));
            const rows = Math.ceil(exportedData.length / cols);
            const canvas = document.createElement('canvas');
            canvas.width  = SIZE * cols;
            canvas.height = SIZE * rows;
            const ctx = canvas.getContext('2d');
            await Promise.all(exportedData.map(async (el, i) => {
                const url = urls[`${el.type}_${el.seed}`];
                if (!url) return;
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.src = url;
                try {
                    await img.decode();
                    const scale = Math.min(SIZE / img.width, SIZE / img.height);
                    ctx.drawImage(img, (i % cols) * SIZE + (SIZE - img.width * scale) / 2, Math.floor(i / cols) * SIZE + (SIZE - img.height * scale) / 2, img.width * scale, img.height * scale);
                } catch { /* skip */ }
            }));
            canvas.toBlob((blob) => {
                if (!blob) return;
                const url = URL.createObjectURL(blob);
                const a   = document.createElement('a');
                a.href = url; a.download = `voxiom_inventory_${Date.now()}.png`; a.click();
                URL.revokeObjectURL(url);
            }, 'image/png');
        }
    }

    // =========================================================================
    // SECTION 20 — ADVANCED INVENTORY: Main wiring
    // =========================================================================

    // inv is created immediately so the fetch intercept below can reference it
    // at document-start, before the game makes any network requests.
    const inv = new AdvancedInventory();
    console.log('[VoxInv] AdvancedInventory instance created');

    // ── Intercept fetch — must run at document-start, before game SPA fires ──
    // The game fetches /profile/myinv as soon as the inventory page loads.
    // If we wait for DOMContentLoaded the request has already happened and
    // inv.data is never populated.

    let inventoryData = null;
    let listedData    = null;

    const _fetch = window.fetch.bind(window);
    // The game fetches /profile/myinv before our script runs (readyState is
    // already 'interactive' by the time we execute). Every interception approach
    // fails because we're always too late. Instead, we make the request ourselves
    // on button click using GM_xmlhttpRequest, which runs in the privileged
    // userscript context and bypasses both the sandbox and the page's CSP.

    const gmFetchInventory = () => new Promise((resolve, reject) => {
        console.log('[VoxInv] GM_xmlhttpRequest → /profile/myinv');
        GM_xmlhttpRequest({
            method:  'POST',
            url:     'https://voxiom.io/profile/myinv',
            headers: { 'Content-Length': '0' },
            timeout: 10000,
            onload:  (r) => {
                console.log('[VoxInv] /profile/myinv response status:', r.status);
                if (r.status !== 200) return reject(new Error('status ' + r.status));
                try { resolve(JSON.parse(r.responseText)); }
                catch (e) { reject(e); }
            },
            onerror:   (e) => reject(new Error('network error')),
            ontimeout: ()  => reject(new Error('timeout')),
        });
    });

    const gmFetchMarket = () => new Promise((resolve, reject) => {
        const cached = sessionStorage.getItem(MARKET_JSON_URL);
        if (cached) { console.log('[VoxInv] market JSON from cache'); return resolve(JSON.parse(cached)); }
        console.log('[VoxInv] GM_xmlhttpRequest → market JSON');
        GM_xmlhttpRequest({
            method:  'GET',
            url:     MARKET_JSON_URL,
            timeout: 10000,
            onload:  (r) => {
                if (r.status !== 200) return reject(new Error('market status ' + r.status));
                try {
                    const data = JSON.parse(r.responseText);
                    sessionStorage.setItem(MARKET_JSON_URL, r.responseText);
                    resolve(data);
                } catch (e) { reject(e); }
            },
            onerror:   (e) => reject(new Error('market network error')),
            ontimeout: ()  => reject(new Error('market timeout')),
        });
    });

    // Called when the button is clicked — loads data fresh then opens the modal.
    const loadAndOpen = async () => {
        console.log('[VoxInv] loadAndOpen: fetching inventory + market data...');
        try {
            const [invResponse, marketData] = await Promise.all([gmFetchInventory(), gmFetchMarket()]);
            console.log('[VoxInv] /profile/myinv success:', invResponse?.success, 'items:', invResponse?.data?.length);
            console.log('[VoxInv] market JSON items:', marketData?.length);
            if (!invResponse?.data) { console.error('[VoxInv] no data in response'); return; }
            inv.data = {
                ...invResponse,
                data: invResponse.data.map((el) => {
                    const skin = marketData.find(({ id }) => id === el.type) || {};
                    return { ...el, name: skin.name || el.name || '', rotation: skin.rotation ?? el.rotation, model: skin.type || el.model || '', rarity: skin.rarity || el.rarity || '' };
                })
            };
            inv.marketData = marketData;
            console.log('[VoxInv] inv.data SET — item count:', inv.data.data.length);
            inv.open();
        } catch (e) {
            console.error('[VoxInv] loadAndOpen failed:', e);
        }
    };

    // ── Everything that touches the DOM waits for DOMContentLoaded ───────────

    const initAdvancedInventory = () => {
        console.log('[VoxInv] initAdvancedInventory running, inv.data at DOM-ready:', inv.data ? 'SET (' + inv.data.data?.length + ' items)' : 'NULL');
        inv.mount();

        // installSkinRendererHook patches Object.prototype.mark — defer it past
        // DOMContentLoaded so React has already initialised its event system.
        installSkinRendererHook();

        // ── Save helpers ──────────────────────────────────────────────────────

        const saveBlob = (() => {
            const a = document.createElement('a');
            document.body.appendChild(a);
            a.style.display = 'none';
            return (blob, fileName) => {
                const url = URL.createObjectURL(blob);
                a.href = url; a.download = fileName; a.click();
                URL.revokeObjectURL(url);
            };
        })();

        const savePageSkins = (name) => {
            const canvas = document.createElement('canvas');
            const ctx    = canvas.getContext('2d');
            const skins  = document.querySelectorAll('.cJoQGw');
            if (!skins.length) return;
            const imgSize  = skins[0].firstChild.height;
            canvas.width   = imgSize * 4;
            canvas.height  = Math.ceil(skins.length / 4) * imgSize;
            let x = 0, y = 0;
            skins.forEach((skin, i) => {
                if (i && !(i % 4)) { x = 0; y += imgSize; }
                ctx.drawImage(skin.firstChild, x, y, imgSize, imgSize);
                x += imgSize;
            });
            canvas.toBlob(blob => saveBlob(blob, (name || 'inventory') + '.png'), 'image/png');
        };

        let savingAll = false;
        const saveAllSkins = () => {
            const nextBtn   = document.querySelectorAll('.YqXMr')[1];
            const pageLabel = document.querySelector('.bzHBrN');
            savingAll = true;
            savePageSkins('inventory-' + (pageLabel?.innerText || 'page'));
            if (!nextBtn || nextBtn.style.visibility === 'hidden') savingAll = false;
            else nextBtn.click();
        };

        window._vxSavePageSkins = savePageSkins;
        window._vxSaveAllSkins  = saveAllSkins;

        // ── Toolbar button injection ──────────────────────────────────────────

        let toolbarInterval = null;
        const checkAndInjectToolbar = (url) => {
            if (!url || url.startsWith('blob')) return;
            clearInterval(toolbarInterval);
            const isInventory = url.includes('loadouts') && !/market|sales|history/.test(url);
            console.log('[VoxInv] checkAndInjectToolbar:', url, '| isInventory:', isInventory);
            if (isInventory) {
                toolbarInterval = setInterval(() => {
                    const toolbar = document.querySelector('.iRauPR');
                    if (!toolbar) { console.log('[VoxInv] waiting for toolbar .iRauPR...'); }
                    if (toolbar && !document.querySelector('.vxiomSkinsButton')) {
                        const btn = document.createElement('div');
                        btn.className   = 'vxiomSkinsButton';
                        btn.textContent = 'Advanced Sorting';
                        btn.addEventListener('click', () => {
                            console.log('[VoxInv] Advanced Sorting clicked');
                            // If we already have data from a previous load, just open.
                            // Otherwise fetch fresh data first.
                            if (inv.data) { inv.open(); } else { loadAndOpen(); }
                        });
                        toolbar.appendChild(btn);
                        console.log('[VoxInv] Advanced Sorting button injected into toolbar');
                    }
                    if (savingAll && document.querySelector('.cJoQGw')) saveAllSkins();
                }, 500);
            }
        };

        if (window.navigation) {
            window.navigation.addEventListener('navigate', e => setTimeout(() => checkAndInjectToolbar(e.destination.url)));
        }
        checkAndInjectToolbar(window.location.href);

        // ── Market time-left injection ────────────────────────────────────────

        const observer = new MutationObserver(() => {
            const { pathname } = window.location;
            const isMarket = pathname === '/loadouts/market' || (pathname === '/loadouts' && document.querySelector('.dzKqCZ'));
            const isSales  = pathname === '/loadouts/sales';
            if (!isMarket && !isSales) return;
            if (document.querySelector('.vxTimeInjected')) return;

            const items = isMarket ? inventoryData?.data?.market_items : listedData?.data?.player_market_items;
            if (!items) return;

            document.querySelectorAll('.cJoQGw').forEach((card, i) => {
                const skin = items[i];
                if (!skin) return;
                const pricePill = [...card.querySelectorAll('div')].find(d => {
                    const img  = d.querySelector('img');
                    const span = d.querySelector('span');
                    return img && span && d.children.length <= 3;
                });
                if (!pricePill) return;
                const priceSpan = pricePill.querySelector('span');
                if (!priceSpan || pricePill.querySelector('.vxTimeInjected')) return;

                const expiresAt = skin.listed_time + 1_209_600_000;
                const msLeft    = Math.max(0, expiresAt - Date.now());
                const d         = Math.floor(msLeft / 86_400_000);
                const h         = Math.floor((msLeft % 86_400_000) / 3_600_000);
                const label     = msLeft === 0 ? 'expired' : (d > 0 ? `${d}d ${h}h` : `${h}h`);
                const isUrgent  = msLeft > 0 && msLeft < 86_400_000;

                const timeEl = document.createElement('span');
                timeEl.className   = 'vxTimeInjected';
                timeEl.textContent = ' · ' + label;
                timeEl.style.cssText = `font-size:inherit;opacity:0.85;white-space:nowrap;${isUrgent ? 'color:#ff7070' : 'color:inherit'}`;
                priceSpan.after(timeEl);

                if (isUrgent) {
                    card.style.outline      = '2px solid rgba(255,80,80,.6)';
                    card.style.borderRadius = '4px';
                }
            });
        });

        const appRoot = document.getElementById('app') || document.body;
        observer.observe(appRoot, { childList: true, subtree: true });
    };

    // =========================================================================
    // SECTION 21 — Entry point
    // =========================================================================

    // fetch intercept is already live (above). Only DOM work is deferred.
    console.log('[VoxInv] entry point — readyState:', document.readyState);
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initAdvancedInventory);
    } else {
        initAdvancedInventory();
    }

})();
