
/* ==========================================
   JESSY AI V5
   UBINTZE TECHNOLOGIES
   Backend: Render + Gemini
========================================== */

"use strict";

const API_BASE_URL = "https://jesssy-ai.onrender.com";
const CHAT_API_URL = `${API_BASE_URL}/api/chat/stream`;
const HEALTH_API_URL = `${API_BASE_URL}/health`;

const STORAGE_KEY = "jessy_ai_v5_conversations";
const MAX_HISTORY = 20;
const MAX_MESSAGES = 100;

/* ==========================================
   ELEMENTS
========================================== */

const $ = (id) => document.getElementById(id);

const elements = {
  sidebar: $("sidebar"),
  sidebarClose: $("sidebarClose"),
  sidebarOverlay: $("sidebarOverlay"),
  menuButton: $("menuButton"),
  newChatButton: $("newChatButton"),
  chatHistory: $("chatHistory"),
  welcomeScreen: $("welcomeScreen"),
  messagesArea: $("messagesArea"),
  messagesContainer: $("messagesContainer"),
  chatForm: $("chatForm"),
  messageInput: $("messageInput"),
  sendButton: $("sendButton"),
  sendButtonIcon: $("sendButtonIcon"),
  connectionStatus: $("connectionStatus"),
  webSearchButton: $("webSearchButton"),
  voiceButton: $("voiceButton"),
  voiceStatus: $("voiceStatus"),
  themeButton: $("themeButton"),
  clearChatButton: $("clearChatButton"),
  searchHistoryButton: $("searchHistoryButton"),
  searchDialog: $("searchDialog"),
  closeSearchButton: $("closeSearchButton"),
  historySearchInput: $("historySearchInput"),
  searchResults: $("searchResults"),
  year: $("year")
};

/* ==========================================
   STATE
========================================== */

let conversations = loadConversations();
let currentConversationId = null;
let isSending = false;
let webSearchEnabled = false;
let recognition = null;
let activeAbortController = null;

const conversationHistory = [];

/* ==========================================
   UTILITIES
========================================== */

function createId() {
  if (window.crypto && crypto.randomUUID) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function createTitle(message) {
  const clean = String(message).trim().replace(/\s+/g, " ");
  return clean.length > 38 ? clean.slice(0, 38) + "..." : clean;
}

function scrollToBottom() {
  elements.messagesArea.scrollTop =
    elements.messagesArea.scrollHeight;
}

function showWelcome() {
  elements.welcomeScreen.hidden = false;
  elements.messagesArea.hidden = true;
}

function showMessages() {
  elements.welcomeScreen.hidden = true;
  elements.messagesArea.hidden = false;
}

function setConnectionStatus(connected, label) {
  elements.connectionStatus.classList.toggle("offline", !connected);

  elements.connectionStatus.innerHTML = `
    <span class="status-dot"></span>
    ${escapeHTML(label)}
  `;
}

/* ==========================================
   LOCAL STORAGE
========================================== */

function loadConversations() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : [];

    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("Unable to load conversations:", error);
    return [];
  }
}

function saveConversations() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(conversations.slice(0, MAX_MESSAGES))
    );
  } catch (error) {
    console.error("Unable to save conversations:", error);
  }
}

function getCurrentConversation() {
  return conversations.find(
    (conversation) => conversation.id === currentConversationId
  );
}

function createConversation() {
  const conversation = {
    id: createId(),
    title: "New conversation",
    messages: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };

  conversations.unshift(conversation);
  currentConversationId = conversation.id;

  saveConversations();
  renderChatHistory();
  renderMessages();

  return conversation;
}

/* ==========================================
   CHAT HISTORY
========================================== */

function renderChatHistory() {
  elements.chatHistory.innerHTML = "";

  if (!conversations.length) {
    elements.chatHistory.innerHTML =
      '<p class="history-empty">Your conversations will appear here.</p>';
    return;
  }

  conversations.forEach((conversation) => {
    const button = document.createElement("button");

    button.type = "button";
    button.className =
      "history-item" +
      (conversation.id === currentConversationId ? " active" : "");

    button.innerHTML = `
      <span>▤</span>
      <span>${escapeHTML(conversation.title)}</span>
    `;

    button.addEventListener("click", () => {
      openConversation(conversation.id);
    });

    elements.chatHistory.appendChild(button);
  });
}

function openConversation(id) {
  const conversation = conversations.find((item) => item.id === id);

  if (!conversation) return;

  currentConversationId = id;
  renderChatHistory();
  renderMessages();
  closeSidebar();
}

function renderMessages() {
  const conversation = getCurrentConversation();

  elements.messagesContainer.innerHTML = "";

  if (!conversation || !conversation.messages.length) {
    showWelcome();
    return;
  }

  showMessages();

  conversation.messages.forEach((message) => {
    addMessageToDOM(message.role, message.content, false);
  });

  scrollToBottom();
}

function addMessageToDOM(role, content, showActions = true) {
  const wrapper = document.createElement("article");

  wrapper.className = `message ${role}`;

  const avatar = role === "assistant" ? "J" : "U";
  const author = role === "assistant" ? "JESSY AI" : "You";

  wrapper.innerHTML = `
    <div class="message-avatar">${avatar}</div>
    <div class="message-content">
      <div class="message-author">${author}</div>
      <div class="message-text">${formatMessage(content)}</div>
      ${showActions && role === "assistant" ? `
        <div class="message-actions">
          <button type="button" class="copy-message">Copy</button>
          <button type="button" class="speak-message">Read aloud</button>
        </div>
      ` : ""}
    </div>
  `;

  if (showActions && role === "assistant") {
    wrapper.querySelector(".copy-message").addEventListener("click", () => {
      copyText(content);
    });

    wrapper.querySelector(".speak-message").addEventListener("click", () => {
      speakText(content);
    });
  }

  elements.messagesContainer.appendChild(wrapper);
  scrollToBottom();

  return wrapper;
}

/* ==========================================
   MESSAGE FORMATTING
========================================== */

/*
  Basic safe formatting:
  - HTML is escaped.
  - Markdown-style code fences are displayed.
  - No untrusted HTML is executed.
*/

function formatMessage(content) {
  const escaped = escapeHTML(content);

  const blocks = [];

  let formatted = escaped.replace(
    /```([\w-]*)\n?([\s\S]*?)```/g,
    (match, language, code) => {
      const index = blocks.length;

      blocks.push({
        language: language || "Code",
        code: code.trim()
      });

      return `@@CODE_BLOCK_${index}@@`;
    }
  );

  formatted = formatted
    .replace(/^### (.+)$/gm, "<h3>$1</h3>")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/^# (.+)$/gm, "<h1>$1</h1>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  const lines = formatted.split("\n");
  let output = "";
  let inList = false;

  for (const line of lines) {
    if (/^\s*[-*] /.test(line)) {
      if (!inList) {
        output += "<ul>";
        inList = true;
      }

      output += `<li>${line.replace(/^\s*[-*] /, "")}</li>`;
      continue;
    }

    if (inList) {
      output += "</ul>";
      inList = false;
    }

    if (/^\s*\d+\. /.test(line)) {
      output += `<p>${line}</p>`;
    } else if (/^&gt; /.test(line)) {
      output += `<blockquote>${line.replace(/^&gt; /, "")}</blockquote>`;
    } else if (line.trim()) {
      output += `<p>${line}</p>`;
    }
  }

  if (inList) output += "</ul>";

  blocks.forEach((block, index) => {
    const placeholder = `@@CODE_BLOCK_${index}@@`;

    const codeHTML = `
      <pre><code class="language-${escapeHTML(block.language)}">${escapeHTML(block.code)}</code></pre>
    `;

    output = output.replace(placeholder, codeHTML);
  });

  return output;
}

/* ==========================================
   TYPING INDICATOR
========================================== */

function showTypingIndicator() {
  const wrapper = document.createElement("article");

  wrapper.className = "message assistant";
  wrapper.id = "typingIndicator";

  wrapper.innerHTML = `
    <div class="message-avatar">J</div>
    <div class="message-content">
      <div class="message-author">JESSY AI</div>
      <div class="typing-indicator">
        <span></span><span></span><span></span>
      </div>
    </div>
  `;

  elements.messagesContainer.appendChild(wrapper);
  scrollToBottom();
}

function removeTypingIndicator() {
  $("typingIndicator")?.remove();
}

/* ==========================================
   CHAT API
========================================== */

async function checkBackend() {
  try {
    const response = await fetch(HEALTH_API_URL, {
      method: "GET",
      cache: "no-store"
    });

    if (!response.ok) {
      throw new Error("Backend health check failed");
    }

    const data = await response.json();

    setConnectionStatus(
      data.status === "healthy" && data.ai_configured === true,
      data.status === "healthy" ? "AI Connected" : "AI unavailable"
    );

  } catch (error) {
    console.error("Backend connection error:", error);
    setConnectionStatus(false, "Connection unavailable");
  }
}

async function sendMessage(message) {
  const cleanMessage = String(message).trim();

  if (!cleanMessage || isSending) return;

  if (cleanMessage.length > 8000) {
    alert("Your message is too long. Please use fewer than 8000 characters.");
    return;
  }

  let conversation = getCurrentConversation();

  if (!conversation) {
    conversation = createConversation();
  }

  const userMessage = {
    role: "user",
    content: cleanMessage,
    timestamp: Date.now()
  };

  conversation.messages.push(userMessage);
  conversation.updatedAt = Date.now();

  if (conversation.messages.length === 1) {
    conversation.title = createTitle(cleanMessage);
  }

  saveConversations();
  renderChatHistory();
  showMessages();

  addMessageToDOM("user", cleanMessage, false);

  elements.messageInput.value = "";
  resizeTextarea();

  isSending = true;
  elements.sendButton.disabled = true;
  elements.sendButtonIcon.textContent = "…";

  showTypingIndicator();

  activeAbortController = new AbortController();

  const history = conversation.messages
    .slice(-MAX_HISTORY)
    .slice(0, -1)
    .map((message) => ({
      role: message.role,
      content: message.content
    }));

  try {
    const response = await fetch(CHAT_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        message: cleanMessage,
        history,
        language: "auto",
        web_search: webSearchEnabled
      }),
      signal: activeAbortController.signal
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `API error ${response.status}: ${errorText.slice(0, 500)}`
      );
    }

    const contentType = response.headers.get("content-type") || "";

    if (contentType.includes("text/event-stream")) {
      throw new Error(
        "The server returned an unexpected event stream. Expected plain text."
      );
    }

    let answer = "";

    removeTypingIndicator();

    const assistantWrapper = addMessageToDOM(
      "assistant",
      "",
      false
    );

    const messageText = assistantWrapper.querySelector(".message-text");

    if (response.body && response.body.getReader) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { value, done } = await reader.read();

        if (done) break;

        answer += decoder.decode(value, { stream: true });

        messageText.innerHTML = formatMessage(answer);
        scrollToBottom();
      }

      answer += decoder.decode();

    } else {
      answer = await response.text();
    }

    if (!answer.trim()) {
      throw new Error("JESSY AI returned an empty response.");
    }

    messageText.innerHTML = formatMessage(answer);

    const assistantMessage = {
      role: "assistant",
      content: answer,
      timestamp: Date.now()
    };

    conversation.messages.push(assistantMessage);
    conversation.updatedAt = Date.now();

    if (conversation.messages.length > MAX_MESSAGES) {
      conversation.messages = conversation.messages.slice(-MAX_MESSAGES);
    }

    saveConversations();
    renderChatHistory();

    addAssistantActions(assistantWrapper, answer);

    setConnectionStatus(true, "AI Connected");

  } catch (error) {
    removeTypingIndicator();

    if (error.name === "AbortError") {
      return;
    }

    console.error("JESSY AI error:", error);

    const errorMessage =
      "I'm sorry, I couldn't complete that request. Please check your connection and try again.";

    addMessageToDOM("assistant", errorMessage, false);

    const current = getCurrentConversation();

    if (current) {
      current.messages.push({
        role: "assistant",
        content: errorMessage,
        timestamp: Date.now()
      });

      saveConversations();
    }

    setConnectionStatus(false, "Connection issue");

  } finally {
    isSending = false;
    activeAbortController = null;

    elements.sendButton.disabled = false;
    elements.sendButtonIcon.textContent = "↑";

    elements.messageInput.focus();
  }
}

/* ==========================================
   ASSISTANT ACTIONS
========================================== */

function addAssistantActions(wrapper, content) {
  const actions = document.createElement("div");

  actions.className = "message-actions";

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.textContent = "Copy";

  copyButton.addEventListener("click", () => {
    copyText(content);
  });

  const speakButton = document.createElement("button");
  speakButton.type = "button";
  speakButton.textContent = "Read aloud";

  speakButton.addEventListener("click", () => {
    speakText(content);
  });

  actions.append(copyButton, speakButton);
  wrapper.querySelector(".message-content").appendChild(actions);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    alert("Copied!");
  } catch (error) {
    console.error("Copy failed:", error);
    alert("Unable to copy. Please select the text manually.");
  }
}

/* ==========================================
   VOICE INPUT
========================================== */

function initializeVoice() {
  const SpeechRecognition =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;

  if (!SpeechRecognition) {
    elements.voiceButton.disabled = true;
    elements.voiceStatus.textContent = "Voice input unsupported";
    return;
  }

  recognition = new SpeechRecognition();

  recognition.lang = "en-IN";
  recognition.continuous = false;
  recognition.interimResults = true;

  recognition.onstart = () => {
    elements.voiceStatus.textContent = "Listening...";
    elements.voiceButton.classList.add("active");
  };

  recognition.onresult = (event) => {
    let transcript = "";

    for (let i = event.resultIndex; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }

    elements.messageInput.value = transcript;
    resizeTextarea();
  };

  recognition.onerror = (event) => {
    console.error("Voice error:", event.error);
    elements.voiceStatus.textContent = "Voice error";
  };

  recognition.onend = () => {
    elements.voiceStatus.textContent = "";
    elements.voiceButton.classList.remove("active");
  };

  elements.voiceButton.addEventListener("click", () => {
    try {
      recognition.start();
    } catch (error) {
      console.error("Unable to start voice recognition:", error);
    }
  });
}

/* ==========================================
   VOICE OUTPUT
========================================== */

function speakText(text) {
  if (!("speechSynthesis" in window)) {
    alert("Voice output is not supported in this browser.");
    return;
  }

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);

  utterance.rate = 1;
  utterance.pitch = 1;

  window.speechSynthesis.speak(utterance);
}

/* ==========================================
   WEB SEARCH TOGGLE
========================================== */

elements.webSearchButton.addEventListener("click", () => {
  webSearchEnabled = !webSearchEnabled;

  elements.webSearchButton.setAttribute(
    "aria-pressed",
    String(webSearchEnabled)
  );

  elements.webSearchButton.classList.toggle(
    "active",
    webSearchEnabled
  );
});

/* ==========================================
   THEME
========================================== */

function applyTheme(theme) {
  document.body.classList.toggle(
    "light-theme",
    theme === "light"
  );

  elements.themeButton.textContent =
    theme === "light" ? "☀" : "◐";

  localStorage.setItem("jessy_ai_theme", theme);
}

elements.themeButton.addEventListener("click", () => {
  const nextTheme =
    document.body.classList.contains("light-theme")
      ? "dark"
      : "light";

  applyTheme(nextTheme);
});

/* ==========================================
   SIDEBAR
========================================== */

function openSidebar() {
  elements.sidebar.classList.add("open");
  elements.sidebarOverlay.classList.add("open");
}

function closeSidebar() {
  elements.sidebar.classList.remove("open");
  elements.sidebarOverlay.classList.remove("open");
}

elements.menuButton.addEventListener("click", openSidebar);
elements.sidebarClose.addEventListener("click", closeSidebar);
elements.sidebarOverlay.addEventListener("click", closeSidebar);

/* ==========================================
   NEW CHAT
========================================== */

elements.newChatButton.addEventListener("click", () => {
  if (isSending) return;

  currentConversationId = null;
  createConversation();
  showWelcome();
  closeSidebar();
  elements.messageInput.focus();
});

/* ==========================================
   CLEAR CHAT
========================================== */

elements.clearChatButton.addEventListener("click", () => {
  if (!currentConversationId) return;

  const confirmed = confirm(
    "Clear this conversation from your history?"
  );

  if (!confirmed) return;

  conversations = conversations.filter(
    (conversation) => conversation.id !== currentConversationId
  );

  currentConversationId = null;

  saveConversations();
  renderChatHistory();
  renderMessages();
});

/* ==========================================
   SEARCH HISTORY
========================================== */

elements.searchHistoryButton.addEventListener("click", () => {
  elements.searchDialog.showModal();
  elements.historySearchInput.focus();
  closeSidebar();
});

elements.closeSearchButton.addEventListener("click", () => {
  elements.searchDialog.close();
});

elements.historySearchInput.addEventListener("input", () => {
  const query = elements.historySearchInput.value
    .trim()
    .toLowerCase();

  elements.searchResults.innerHTML = "";

  const results = conversations.filter((conversation) => {
    const text = conversation.messages
      .map((message) => message.content)
      .join(" ")
      .toLowerCase();

    return conversation.title.toLowerCase().includes(query) ||
      text.includes(query);
  });

  results.forEach((conversation) => {
    const button = document.createElement("button");

    button.className = "search-result-item";
    button.type = "button";
    button.textContent = conversation.title;

    button.addEventListener("click", () => {
      elements.searchDialog.close();
      openConversation(conversation.id);
    });

    elements.searchResults.appendChild(button);
  });

  if (!results.length) {
    elements.searchResults.textContent = "No matching conversations.";
  }
});

/* ==========================================
   INPUT HANDLING
========================================== */

function resizeTextarea() {
  elements.messageInput.style.height = "auto";

  elements.messageInput.style.height =
    Math.min(elements.messageInput.scrollHeight, 180) + "px";
}

elements.messageInput.addEventListener("input", resizeTextarea);

elements.messageInput.addEventListener("keydown", (event) => {
  if (
    event.key === "Enter" &&
    !event.shiftKey &&
    !event.isComposing
  ) {
    event.preventDefault();
    elements.chatForm.requestSubmit();
  }
});

elements.chatForm.addEventListener("submit", (event) => {
  event.preventDefault();

  sendMessage(elements.messageInput.value);
});

/* ==========================================
   SUGGESTION CARDS
========================================== */

document.querySelectorAll("[data-prompt]").forEach((button) => {
  button.addEventListener("click", () => {
    const prompt = button.dataset.prompt;

    elements.messageInput.value = prompt;
    resizeTextarea();
    sendMessage(prompt);
  });
});

/* ==========================================
   KEYBOARD SHORTCUT
========================================== */

document.addEventListener("keydown", (event) => {
  if (
    (event.ctrlKey || event.metaKey) &&
    event.key.toLowerCase() === "k"
  ) {
    event.preventDefault();
    elements.searchDialog.showModal();
    elements.historySearchInput.focus();
  }

  if (event.key === "Escape") {
    closeSidebar();
  }
});

/* ==========================================
   INITIALIZATION
========================================== */

function initializeApp() {
  const savedTheme = localStorage.getItem("jessy_ai_theme");

  applyTheme(savedTheme === "light" ? "light" : "dark");

  if (elements.year) {
    elements.year.textContent = new Date().getFullYear();
  }

  renderChatHistory();

  if (conversations.length) {
    openConversation(conversations[0].id);
  } else {
    showWelcome();
  }

  initializeVoice();
  checkBackend();

  console.log("JESSY AI V5 initialized.");
}

initializeApp();
