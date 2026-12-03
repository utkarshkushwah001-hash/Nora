const state = {
    token: localStorage.token || '',
    conversation: null,
    recognition: null,
    voiceEnabled: localStorage.noraVoice === 'on'
};

const $ = s => document.querySelector(s);


let selectedVoice = null;

function pickFemaleVoice() {
    const voices = window.speechSynthesis?.getVoices() || [];
    if (!voices.length) return null;

    return (
        voices.find(v => /Google US English|Microsoft (Jenny|Aria|Zira)|Samantha|Victoria|Karen|Moira|Tessa/i.test(v.name)) ||
        voices.find(v => /^en/i.test(v.lang) && /female/i.test(v.name)) ||
        voices.find(v => /^en/i.test(v.lang)) ||
        voices[0] ||
        null
    );
}

selectedVoice = pickFemaleVoice();
window.speechSynthesis?.addEventListener('voiceschanged', () => {
    selectedVoice = pickFemaleVoice();
});

const api = async (path, opt = {}) => {
    const r = await fetch(path, {
        ...opt,
        headers: {
            'Content-Type': 'application/json',
            ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}),
            ...(opt.headers || {})
        }
    });

    if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        const detail = typeof body.detail === 'string' ? body.detail : body.detail?.[0]?.msg;
        const error = new Error(detail || `Request failed (${r.status})`);
        error.status = r.status;
        throw error;
    }

    return r.headers.get('content-type')?.includes('json')
        ? r.json()
        : r;
};

const esc = s => String(s).replace(
    /[&<>]/g,
    c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;'
    }[c])
);

const modal = (id, on = true) => {
    const el = $('#' + id);
    if (el) el.classList.toggle('open', on);
};

function simpleWelcome() {
    const w = $('#welcome');
    if (w) {
        w.innerHTML = '<h1>Hi.</h1>';
    }
}

function warmTheme() {
    const root = document.documentElement;

    root.style.setProperty('--bg', '#241d1a');
    root.style.setProperty('--panel', '#302622');
    root.style.setProperty('--panel2', '#3a2e29');
    root.style.setProperty('--line', '#504039');
    root.style.setProperty('--text', '#fff7ef');
    root.style.setProperty('--muted', '#c5afa1');
    root.style.setProperty('--lime', '#e5b96d');
}

function voiceButton() {
    if ($('#voiceToggle')) return;

    const b = document.createElement('button');

    b.id = 'voiceToggle';

    b.onclick = () => {
        state.voiceEnabled = !state.voiceEnabled;

        localStorage.noraVoice =
            state.voiceEnabled ? 'on' : 'off';

        b.textContent =
            state.voiceEnabled ? 'Voice on' : 'Voice off';

        if (!state.voiceEnabled) {
            window.speechSynthesis?.cancel();
        }
    };

    b.textContent =
        state.voiceEnabled ? 'Voice on' : 'Voice off';

    const stopButton = $('#stopSpeech');

    if (stopButton) {
        stopButton.before(b);
    }
}

async function boot() {
    warmTheme();
    voiceButton();

    if (!state.token) return;

    try {
        const s = await api('/settings');

        if ($('#userName')) {
            $('#userName').textContent = s.name;
        }

        if ($('#avatar')) {
            $('#avatar').textContent =
                s.name ? s.name[0].toUpperCase() : 'N';
        }

        if ($('#memoryEnabled')) {
            $('#memoryEnabled').checked = s.memory_enabled;
        }

        if ($('#responseLength')) {
            $('#responseLength').value = s.response_length;
        }

        if ($('#auth')) {
            $('#auth').classList.add('hidden');
        }

        simpleWelcome();

        await list();

    } catch (err) {
        if (err.status === 401) {
            delete localStorage.token;
            state.token = '';
        } else {
            $('#authError').textContent = err.message;
        }
    }
}

async function list() {
    try {
        const search = $('#search')?.value || '';

        const cs = await api(
            '/conversations?q=' +
            encodeURIComponent(search)
        );

        if (!$('#history')) return;

        $('#history').innerHTML =
            cs.map(c =>
                `<button class="conv ${c.id === state.conversation ? 'active' : ''}" data-id="${c.id}">
                    ${esc(c.title)}
                </button>`
            ).join('') ||
            '<div class="smallcap">NO CONVERSATIONS YET</div>';

        document.querySelectorAll('.conv').forEach(b => {
            b.onclick = () => load(Number(b.dataset.id));
        });

    } catch (err) {
        console.error('Conversation list error:', err);
    }
}

async function make() {
    try {
        const c = await api('/conversations', {
            method: 'POST',
            body: '{}'
        });

        await load(c.id);
        await list();

        $('#input')?.focus();

    } catch (err) {
        console.error('Could not create conversation:', err);
    }
}

function add(role, content, id) {
    $('#welcome')?.remove();

    const m = document.createElement('article');

    m.className = 'message ' + role;

    m.innerHTML = `
        <div class="role">${role === 'user' ? 'YOU' : 'N'}</div>
        <div>
            <div class="bubble">${esc(content)}</div>

            ${
                role === 'assistant'
                    ? `
                        <div class="msg-actions">
                            <button data-copy>Copy</button>
                            <button data-up>👍</button>
                            <button data-down>👎</button>
                        </div>
                    `
                    : ''
            }
        </div>
    `;

    $('#chat')?.append(m);

    if ($('#chat')) {
        $('#chat').scrollTop = $('#chat').scrollHeight;
    }

    const copyButton = m.querySelector('[data-copy]');

    if (copyButton) {
        copyButton.onclick = () => {
            navigator.clipboard.writeText(content);
        };
    }

    if (id) {
        const up = m.querySelector('[data-up]');
        const down = m.querySelector('[data-down]');

        if (up) {
            up.onclick = () => feedback(id, 1);
        }

        if (down) {
            down.onclick = () => feedback(id, -1);
        }
    }

    return m;
}

async function load(id) {
    try {
        state.conversation = id;

        const c = await api('/conversations/' + id);

        $('#chat').innerHTML = '';

        c.messages.forEach(m => {
            add(m.role, m.content, m.id);
        });

        if (!c.messages.length) {
            add('assistant', 'Hi.');
        }

        await list();

    } catch (err) {
        console.error('Load conversation error:', err);
    }
}

async function send(text) {
    if (!text || !text.trim()) return;

    let bubble;
    try {
        if (!state.conversation) {
            await make();
        }

        add('user', text);

        $('#input').value = '';
        $('#input').style.height = '';

        $('#status').innerHTML =
            '<b>●</b>THINKING';

        const assistant = add('assistant', '');
        bubble = assistant.querySelector('.bubble');

        const r = await fetch('/chat/stream', {
            method: 'POST',

            headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer ' + state.token
            },

            body: JSON.stringify({
                conversation_id: state.conversation,
                content: text
            })
        });

        if (!r.ok) {
            const errorText = await r.text();
            throw new Error(errorText);
        }

        if (!r.body) {
            throw new Error('Streaming response is unavailable.');
        }

        const reader = r.body.getReader();
        const decoder = new TextDecoder();

        let buffer = '';
        let whole = '';

        while (true) {
            const { value, done } = await reader.read();

            if (done) break;

            buffer += decoder.decode(value, {
                stream: true
            });

            const events = buffer.split('\n\n');

            buffer = events.pop() || '';

            for (const event of events) {

                const lines = event.split('\n');

                // The backend's closing marker is "event: done\ndata: done" --
                // skip it entirely so its data line never gets appended as text.
                if (lines.some(l => l.trim() === 'event: done')) {
                    continue;
                }

                for (const line of lines) {

                    if (!line.startsWith('data: ')) {
                        continue;
                    }

                    const data = line.slice(6).trim();

                    if (!data || data === '[DONE]') {
                        continue;
                    }

                    let chunk = '';

                    try {
                        chunk = JSON.parse(data);
                    } catch {
                        chunk = data;
                    }

                    if (typeof chunk === 'string') {
                        whole += chunk;
                    }

                    bubble.textContent = whole;

                    if ($('#chat')) {
                        $('#chat').scrollTop =
                            $('#chat').scrollHeight;
                    }
                }
            }
        }

        /*
         * Handle any remaining data in the buffer.
         */
        if (buffer.startsWith('data: ') && !buffer.includes('event: done')) {

            const data = buffer.slice(6).trim();

            if (data && data !== '[DONE]') {

                try {
                    whole += JSON.parse(data);
                } catch {
                    whole += data;
                }

                bubble.textContent = whole;
            }
        }

        /*
         * Voice response.
         */
        if (
            whole &&
            state.voiceEnabled &&
            'speechSynthesis' in window
        ) {
            const u =
                new SpeechSynthesisUtterance(whole);

            u.voice = selectedVoice;

            u.rate = 0.91;
            u.pitch = 1;

            window.speechSynthesis?.cancel();
            speechSynthesis.speak(u);
        }

        if (!whole) {
            bubble.textContent =
                'NORA received the message but returned an empty response.';
        }

    } catch (err) {

        console.error('Chat error:', err);

        const message = 'I couldn’t respond just now. Please try again.';
        if (bubble) bubble.textContent = message;
        else add('assistant', message);
    }

    finally {
        $('#status').innerHTML =
            '<b>●</b>READY TO LISTEN';

        await list();
    }
}

async function feedback(id, rating) {
    try {
        await api('/feedback', {
            method: 'POST',
            body: JSON.stringify({
                message_id: id,
                rating: rating
            })
        });
    } catch (err) {
        console.error('Feedback error:', err);
    }
}

async function memories() {
    try {
        modal('memoryModal');

        const ms = await api('/memories');

        $('#memoryList').innerHTML =
            ms.map(m =>
                `
                <div class="memory">
                    <div>
                        <small>${esc(m.category)}</small>

                        <p>${esc(m.content)}</p>

                        <small style="color:var(--muted);text-transform:none">
                            ${esc(
                                m.why ||
                                'Saved because it may help later.'
                            )}
                        </small>
                    </div>

                    <button class="delete" data-id="${m.id}">
                        ×
                    </button>
                </div>
                `
            ).join('') ||
            '<p style="color:var(--muted)">Nothing saved yet.</p>';

        document.querySelectorAll('.delete').forEach(b => {
            b.onclick = async () => {

                await api(
                    '/memories/' + b.dataset.id,
                    {
                        method: 'DELETE'
                    }
                );

                memories();
            };
        });

    } catch (err) {
        console.error('Memory error:', err);
    }
}


/*
 * Login has intentionally been disabled during development.
 *
 * NORA now uses the development user created by
 * the backend current_user() function.
 */


/*
 * New conversation
 */
if ($('#newChat')) {
    $('#newChat').onclick = make;
}


/*
 * Conversation search
 */
if ($('#search')) {
    $('#search').oninput = list;
}


/*
 * Message composer
 */
if ($('#composer')) {

    $('#composer').onsubmit = e => {
        e.preventDefault();

        send($('#input').value);
    };
}


/*
 * Auto-resize message box
 */
if ($('#input')) {

    $('#input').oninput = e => {

        e.target.style.height = '';

        e.target.style.height =
            Math.min(
                e.target.scrollHeight,
                140
            ) + 'px';
    };
}


/*
 * Memories
 */
if ($('#memoriesBtn')) {
    $('#memoriesBtn').onclick = memories;
}


/*
 * Settings
 */
if ($('#settingsBtn')) {
    $('#settingsBtn').onclick = () =>
        modal('settingsModal');
}


/*
 * Close modals
 */
document.querySelectorAll('[data-close]').forEach(b => {

    b.onclick = () =>
        b.closest('.modal')?.classList.remove('open');
});


/*
 * Add memory
 */
if ($('#memoryForm')) {

    $('#memoryForm').onsubmit = async e => {

        e.preventDefault();

        const value =
            $('#memoryInput').value.trim();

        if (!value) return;

        await api('/memories', {
            method: 'POST',

            body: JSON.stringify({
                content: value,
                category: 'context'
            })
        });

        $('#memoryInput').value = '';

        memories();
    };
}


/*
 * Save settings
 */
if ($('#saveSettings')) {

    $('#saveSettings').onclick = async () => {

        await api('/settings', {
            method: 'PATCH',

            body: JSON.stringify({
                memory_enabled:
                    $('#memoryEnabled').checked,

                response_length:
                    $('#responseLength').value
            })
        });

        modal('settingsModal', false);
    };
}


/*
 * Stop voice
 */
if ($('#stopSpeech')) {

    $('#stopSpeech').onclick = () =>
        window.speechSynthesis?.cancel();
}


/*
 * Microphone / speech recognition
 */
if ($('#mic')) {

    $('#mic').onclick = () => {

        const R =
            window.SpeechRecognition ||
            window.webkitSpeechRecognition;

        if (!R) {
            alert(
                'Speech recognition is not available in this browser.'
            );

            return;
        }

        if (state.recognition) {
            state.recognition.stop();
            return;
        }

        const r =
            state.recognition = new R();

        r.interimResults = true;

        $('#mic').classList.add('listening');

        $('#status').innerHTML =
            '<b>●</b>LISTENING';

        r.onresult = e => {

            $('#input').value =
                [...e.results]
                    .map(x => x[0].transcript)
                    .join('');
        };

        r.onend = () => {

            state.recognition = null;

            $('#mic').classList.remove('listening');

            $('#status').innerHTML =
                '<b>●</b>READY TO LISTEN';
        };

        r.start();
    };
}


/*
 * Start NORA
 */
$('#authForm').onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter || $('#authForm button');
    const error = $('#authError');
    const payload = {
        email: $('#email').value.trim(),
        password: $('#password').value,
        name: $('#name').value.trim()
    };
    const options = { method: 'POST', body: JSON.stringify(payload) };
    button.disabled = true;
    error.textContent = '';

    try {
        let session;
        try {
            session = await api('/auth/login', options);
        } catch (err) {
            if (err.status !== 401) throw err;
            session = await api('/auth/register', options);
        }
        localStorage.token = state.token = session.token;
        $('#password').value = '';
        await boot();
    } catch (err) {
        error.textContent = err.status === 409 ? 'Incorrect email or password' : err.message;
    } finally {
        button.disabled = false;
    }
};

boot();


/*
 * Enter = send
 * Shift + Enter = new line
 */
if ($('#input')) {

    $('#input').addEventListener(
        'keydown',
        e => {

            if (
                e.key === 'Enter' &&
                !e.shiftKey
            ) {
                e.preventDefault();

                $('#composer').requestSubmit();
            }
        }
    );
}