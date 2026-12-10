const state = {
    token: localStorage.token || '',
    conversation: null,
    recognition: null,
    voiceEnabled: localStorage.noraVoice === 'on'
};

const $ = s => document.querySelector(s);


const synth = window.speechSynthesis;
let playback = 0;
const catActivities = new Set();
let typingPause;

function catActivity(activity, active) {
    if (active) catActivities.add(activity);
    else catActivities.delete(activity);
    $('#chatCat').classList.toggle('awake', catActivities.size > 0);
}

function endTyping() {
    clearTimeout(typingPause);
    catActivity('typing', false);
}

function voiceScore(voice) {
    const natural = /natural|neural|premium|enhanced/i.test(voice.name);
    const conversational = /Jenny|Aria|Sonia|Neerja|Samantha|Google .*English/i.test(voice.name);
    const locale = navigator.language?.toLowerCase();
    return (natural ? 100 : 0) + (conversational ? 20 : 0)
        + (voice.lang.toLowerCase() === locale ? 8 : 0) + (voice.default ? 2 : 0);
}

function availableVoices() {
    return (synth?.getVoices() || []).slice().sort((a, b) => voiceScore(b) - voiceScore(a));
}

function preferredVoice(voices) {
    return voices.find(v => v.voiceURI === localStorage.noraVoiceURI)
        || voices.find(v => /^en(?:[-_]|$)/i.test(v.lang))
        || voices.find(v => v.default);
}

function refreshVoiceChoices() {
    const select = $('#speechVoice');
    const voices = availableVoices();
    select.replaceChildren(new Option('Automatic', ''));
    for (const voice of voices) select.add(new Option(voice.name + ' (' + voice.lang + ')', voice.voiceURI));
    select.value = voices.some(v => v.voiceURI === localStorage.noraVoiceURI) ? localStorage.noraVoiceURI : '';
    $('#previewVoice').disabled = !synth;
}

function stopPlayback() {
    playback++;
    catActivity('voice', false);
    synth?.cancel();
}

function speakReply(text) {
    stopPlayback();
    if (!synth) return;
    const spoken = text
        .replace(/```[\s\S]*?```/g, ' Code is shown in the chat. ')
        .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1')
        .replace(/https?:\/\/\S+|【[^】]*】|〖[^〗]*〗/gu, '')
        .replace(/[*`#]+/g, '').replace(/^[ \t]*[-•]\s+/gm, '')
        .replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!spoken) return;
    const voice = preferredVoice(availableVoices());
    const lang = voice?.lang || 'en';
    const sentences = typeof Intl.Segmenter === 'function'
        ? Array.from(new Intl.Segmenter(lang.replace(/_/g, '-'), {granularity:'sentence'}).segment(spoken), part => part.segment)
        : [spoken];
    const session = playback;
    let index = 0;
    function next() {
        if (session !== playback) return;
        if (index >= sentences.length) {
            catActivity('voice', false);
            return;
        }
        const utterance = new SpeechSynthesisUtterance(sentences[index++]);
        if (voice) utterance.voice = voice;
        utterance.lang = lang;
        utterance.rate = 0.98;
        utterance.onstart = () => {
            if (session === playback) catActivity('voice', true);
        };
        utterance.onerror = () => {
            if (session === playback) catActivity('voice', false);
        };
        utterance.onend = next;
        synth.speak(utterance);
    }
    next();
}

refreshVoiceChoices();
synth?.addEventListener('voiceschanged', refreshVoiceChoices);
$('#speechVoice').onchange = event => {
    localStorage.noraVoiceURI = event.target.value;
    stopPlayback();
};
$('#previewVoice').onclick = () => speakReply("Hi, I'm Nora. Take your time. What would you like to talk about?");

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
            stopPlayback();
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

    try {
        let s;
        try {
            s = await api('/settings');
        } catch (error) {
            if (error.status !== 401 || !state.token) throw error;
            delete localStorage.token;
            state.token = '';
            s = await api('/settings');
        }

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

        $('#auth').classList.add('hidden');
        $('.shell').inert = false;
        $('#chatError').textContent = '';

        simpleWelcome();

        await list();

    } catch (err) {
        if (err.status === 401) {
            $('#auth').classList.remove('hidden');
            $('.shell').inert = true;
            $('#email').focus();
        } else {
            const error = $('#auth').classList.contains('hidden') ? $('#chatError') : $('#authError');
            error.textContent = err.message;
        }
    }
}

let listRequest = 0;
let loadRequest = 0;
let pendingConversation = null;
let sending = false;
const deletingChats = new Set();

function showHistory(open) {
    $('.shell').classList.toggle('history-open', open);
    $('#openHistory').setAttribute('aria-expanded', String(open));
    (open ? $('#closeHistory') : $('#openHistory')).focus();
}

async function list() {
    const request = ++listRequest;
    try {
        const search = $('#search').value;
        const conversations = await api('/conversations?q=' + encodeURIComponent(search));
        if (request !== listRequest) return;
        $('#history').innerHTML = conversations.map(conversation => {
            const { id, title } = conversation;
            const active = id === state.conversation;
            return `<div class="conv-row">
                <button type="button" class="conv ${active ? 'active' : ''}" data-id="${id}"
                    aria-current="${active ? 'true' : 'false'}">${esc(title)}</button>
                <button type="button" class="conv-delete" data-delete-chat="${id}"
                    aria-label="Delete chat" title="Delete chat"
                    ${deletingChats.has(id) || (active && sending) ? 'disabled' : ''}>🗑</button>
            </div>`;
        }).join('') || '<div class="smallcap">NO CONVERSATIONS FOUND</div>';

        $('#history').querySelectorAll('[data-id]').forEach(button => {
            button.onclick = () => load(Number(button.dataset.id));
        });
        $('#history').querySelectorAll('[data-delete-chat]').forEach(button => {
            const title = button.previousElementSibling.textContent;
            button.setAttribute('aria-label', 'Delete chat: ' + title);
            button.onclick = () => deleteChat(Number(button.dataset.deleteChat), title, button);
        });
    } catch (error) {
        if (request === listRequest) $('#historyError').textContent = error.message;
    }
}

async function deleteChat(id, title, button) {
    if (deletingChats.has(id) || (sending && state.conversation === id)) return;
    if (!window.confirm(`Delete “${title}” and all its messages?`)) return;
    deletingChats.add(id);
    button.disabled = true;
    $('#historyError').textContent = '';
    try {
        await api('/conversations/' + id, { method: 'DELETE' });
        if (pendingConversation === id) {
            ++loadRequest;
            pendingConversation = null;
        }
        if (state.conversation === id) {
            state.conversation = null;
            $('#chat').innerHTML = '<div class="welcome" id="welcome"><h1>Hi.</h1></div>';
            $('#chatError').textContent = '';
        }
        await list();
        $('#search').focus();
    } catch (error) {
        $('#historyError').textContent = error.message;
        button.disabled = false;
    } finally {
        deletingChats.delete(id);
        const currentButton = $('#history').querySelector(`[data-delete-chat="${id}"]`);
        if (currentButton) currentButton.disabled = false;
    }
}

async function make() {
    const conversation = await api('/conversations', { method: 'POST', body: '{}' });
    await load(conversation.id);
    return conversation.id;
}

function scrollChatToEnd() {
    const chat = $('#chat');
    chat.scrollTop = chat.scrollHeight;
}

function updateReply(bubble, text) {
    const chat = $('#chat');
    const follow = chat.contains(bubble) && chat.scrollHeight - chat.clientHeight - chat.scrollTop <= 40;
    bubble.textContent = text;
    if (follow) scrollChatToEnd();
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

    const copyButton = m.querySelector('[data-copy]');

    if (copyButton) {
        copyButton.onclick = () => {
            navigator.clipboard.writeText(m.querySelector('.bubble').textContent);
        };
    }

    bindRating(m, id);
    return m;
}

function bindRating(article, id) {
    for (const [selector, rating] of [['[data-up]', 1], ['[data-down]', -1]]) {
        const button = article.querySelector(selector);
        if (!button) continue;
        button.hidden = !id;
        button.onclick = id ? () => feedback(id, rating, article) : null;
    }
}

async function load(id) {
    if (deletingChats.has(id) || (sending && state.conversation !== null)) return;
    const request = ++loadRequest;
    pendingConversation = id;
    $('#chatError').textContent = '';
    try {
        const conversation = await api('/conversations/' + id);
        if (request !== loadRequest) return;

        state.conversation = id;
        $('#chat').innerHTML = '';
        conversation.messages.forEach(message => add(message.role, message.content, message.id));
        if (!conversation.messages.length) add('assistant', 'Hi.');
        scrollChatToEnd();

        if ($('.shell').classList.contains('history-open')) showHistory(false);
        await list();
    } catch (error) {
        if (request === loadRequest) {
            const errorBox = $('.shell').classList.contains('history-open') ? $('#historyError') : $('#chatError');
            errorBox.textContent = error.message;
        }
    } finally {
        if (request === loadRequest) pendingConversation = null;
    }
}

async function send(text) {
    if (!text?.trim() || sending || pendingConversation !== null || deletingChats.has(state.conversation)) return;
    sending = true;
    catActivity('reply', true);
    endTyping();
    $('#chatError').textContent = '';
    const activeDelete = $('#history').querySelector(`[data-delete-chat="${state.conversation}"]`);
    if (activeDelete) activeDelete.disabled = true;
    let bubble;
    try {
        const conversationId = state.conversation ?? await make();
        if (conversationId !== state.conversation) return;

        add('user', text);

        $('#input').value = '';
        $('#input').style.height = '';

        $('#status').innerHTML =
            '<b>●</b>THINKING';

        const assistant = add('assistant', '');
        bubble = assistant.querySelector('.bubble');
        scrollChatToEnd();

        const r = await fetch('/chat/stream', {
            method: 'POST',

            headers: {
                'Content-Type': 'application/json',
                ...(state.token ? { Authorization: 'Bearer ' + state.token } : {})
            },

            body: JSON.stringify({
                conversation_id: conversationId,
                content: text
            })
        });

        if (!r.ok) {
            const body = await r.json().catch(() => ({}));
            throw new Error(body.detail || 'The chat service is unavailable.');
        }

        if (!r.body) {
            throw new Error('Streaming response is unavailable.');
        }

        const reader = r.body.getReader();
        const decoder = new TextDecoder();

        let buffer = '';
        let whole = '';
        let completed = false;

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
                if (lines.includes('event: error')) {
                    throw new Error(JSON.parse(lines.find(line => line.startsWith('data: ')).slice(6)));
                }
                if (lines.includes('event: done')) {
                    completed = true;
                    const id = Number(lines.find(line => line.startsWith('id: '))?.slice(4));
                    if (Number.isSafeInteger(id) && id > 0) bindRating(assistant, id);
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

                    updateReply(bubble, whole);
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

                updateReply(bubble, whole);
            }
        }

        if (!completed) throw new Error('The connection closed before the reply finished.');

        /*
         * Voice response.
         */
        if (
            whole &&
            state.voiceEnabled &&
            'speechSynthesis' in window
        ) {
            speakReply(whole);
        }

        if (!whole) {
            bubble.textContent =
                'NORA received the message but returned an empty response.';
        }

    } catch (err) {

        console.error('Chat error:', err);

        const message = err.message || 'The chat service is unavailable.';
        if (!$('#input').value) $('#input').value = text;
        if (bubble) bubble.textContent = message;
        else $('#chatError').textContent = message;
    }

    finally {
        sending = false;
        catActivity('reply', false);
        if (activeDelete) activeDelete.disabled = false;
        $('#status').innerHTML =
            '<b>●</b>READY TO LISTEN';

        await list();
    }
}

async function feedback(id, rating, article) {
    const buttons = article.querySelectorAll('[data-up], [data-down]');
    buttons.forEach(button => { button.disabled = true; });
    try {
        await api('/feedback', {
            method: 'POST',
            body: JSON.stringify({
                message_id: id,
                rating: rating
            })
        });
        article.querySelector('.msg-actions').append(document.createTextNode(' Feedback saved'));
    } catch (err) {
        buttons.forEach(button => { button.disabled = false; });
        $('#chatError').textContent = err.message;
    }
}

async function memories() {
    try {
        modal('memoryModal');
        $('#memoryError').textContent = '';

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

                try {
                    await api(
                        '/memories/' + b.dataset.id,
                        {
                            method: 'DELETE'
                        }
                    );

                    memories();
                } catch (error) {
                    $('#memoryError').textContent = error.message;
                }
            };
        });

    } catch (err) {
        $('#memoryError').textContent = err.message;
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
$('#newChat').onclick = async () => {
    if (sending) return;
    const button = $('#newChat');
    button.disabled = true;
    try {
        await make();
        $('#input').focus();
    } catch (error) {
        $('#historyError').textContent = error.message;
    } finally {
        button.disabled = false;
    }
};

$('#openHistory').onclick = () => showHistory(true);
$('#closeHistory').onclick = () => showHistory(false);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('.shell').classList.contains('history-open')) {
        showHistory(false);
    }
});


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

    $('#input').addEventListener('blur', endTyping);
    $('#input').oninput = e => {
        clearTimeout(typingPause);
        catActivity('typing', Boolean(e.target.value));
        typingPause = setTimeout(endTyping, 1400);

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

        try {
            await api('/memories', {
                method: 'POST',

                body: JSON.stringify({
                    content: value,
                    category: 'context'
                })
            });

            $('#memoryInput').value = '';

            memories();
        } catch (error) {
            $('#memoryError').textContent = error.message;
        }
    };
}


/*
 * Save settings
 */
if ($('#saveSettings')) {

    $('#saveSettings').onclick = async () => {

        try {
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
        } catch (error) {
            $('#settingsError').textContent = error.message;
        }
    };
}


/*
 * Stop voice
 */
if ($('#stopSpeech')) {

    $('#stopSpeech').onclick = () =>
        stopPlayback();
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

        r.onstart = () => catActivity('mic', true);
        r.onresult = e => {

            $('#input').value =
                [...e.results]
                    .map(x => x[0].transcript)
                    .join('');
        };

        r.onend = () => {

            state.recognition = null;
            catActivity('mic', false);

            $('#mic').classList.remove('listening');

            $('#status').innerHTML =
                '<b>●</b>READY TO LISTEN';
        };

        r.onerror = () => catActivity('mic', false);
        try {
            r.start();
        } catch (error) {
            r.onend();
            $('#chatError').textContent = error.message;
        }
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