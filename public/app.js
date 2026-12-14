const {
  storageKeys: STORAGE_KEYS,
  managementEmail: MANAGEMENT_EMAIL,
  placeholderImage,
  initialTalent,
  services
} = window.NorthbridgeData;

try {
  localStorage.removeItem(STORAGE_KEYS.requests);
} catch (error) {
  console.error("Unable to clear old fan request data from this browser.", error);
}

function readStorage(key, fallback) {
  const saved = localStorage.getItem(key);
  if (!saved) return fallback;
  try {
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error(`Expected an array in ${key}`);
    return parsed;
  } catch (error) {
    console.error(`Unable to read ${key} from local storage.`, error);
    return fallback;
  }
}

let talent = readStorage(STORAGE_KEYS.talent, initialTalent);
let wallets = readStorage(STORAGE_KEYS.wallets, []);
let activeFilter = "All";
let selectedTalent = null;
let selectedService = null;
let currentRequest = null;
let savedRequest = null;
let toastTimer;

const modalBackdrop = document.querySelector("#modal-backdrop");
const modalContent = document.querySelector("#modal-content");
const talentGrid = document.querySelector("#talent-grid");
const talentSearch = document.querySelector("#talent-search");
const toast = document.querySelector("#toast");

function saveStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`Unable to save ${key} to local storage.`, error);
    showToast("Couldn't save changes in this browser. Check storage settings.");
    throw error;
  }
}

function money(amount) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(amount);
}

function safeText(value) {
  const node = document.createElement("span");
  node.textContent = String(value ?? "");
  return node.innerHTML;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2800);
}

async function copyWalletAddress(walletId) {
  const wallet = wallets.find((entry) => entry.id === walletId);
  if (!wallet) {
    showToast("Wallet address unavailable. Refresh and try again.");
    return;
  }

  let copied = false;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(wallet.address);
      copied = true;
    } catch (error) {
      console.warn("Clipboard API failed; trying the compatibility copy method.", error);
    }
  }

  if (!copied && typeof document.execCommand === "function") {
    const textarea = document.createElement("textarea");
    textarea.value = wallet.address;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    document.body.append(textarea);
    textarea.focus();
    textarea.select();
    try {
      copied = document.execCommand("copy");
    } catch (error) {
      console.error("Compatibility clipboard copy failed.", error);
    } finally {
      textarea.remove();
    }
  }

  if (!copied) {
    console.error("Wallet address could not be copied with the available clipboard methods.");
    showToast("Couldn't copy automatically. Select the address and copy it manually.");
    return;
  }

  showToast("Wallet address copied. Verify the asset and network before sending.");
}

function serviceFor(id) {
  return services[id];
}

function servicePrice(person, serviceId) {
  const configuredPrice = Number(person.prices?.[serviceId]);
  return Number.isFinite(configuredPrice) && configuredPrice > 0
    ? configuredPrice
    : serviceFor(serviceId).price;
}

function renderTalent() {
  const query = talentSearch.value.trim().toLowerCase();
  const filtered = talent.filter((person) => {
    const matchesCategory = activeFilter === "All" || person.category === activeFilter;
    const matchesQuery = `${person.name} ${person.role} ${person.location}`.toLowerCase().includes(query);
    return matchesCategory && matchesQuery;
  });
  document.querySelector("#talent-count").textContent = String(filtered.length).padStart(2, "0");
  document.querySelector("#empty-state").hidden = filtered.length !== 0;
  talentGrid.innerHTML = filtered.map((person) => `
    <article class="talent-card" tabindex="0" role="button" data-person="${safeText(person.id)}" aria-label="Explore ${safeText(person.name)}">
      <div class="talent-photo-wrap">
        <img class="talent-photo" src="${safeText(person.image || placeholderImage)}" alt="Portrait of ${safeText(person.name)}" loading="lazy">
        <span class="card-action" aria-hidden="true">↗</span>
      </div>
      <div class="talent-meta"><h3>${safeText(person.name)}</h3><span class="talent-category">${safeText(person.category)} · ${safeText(person.location)}</span></div>
      <p class="talent-subtitle">${safeText(person.role)}</p>
    </article>
  `).join("");
}

async function loadCatalog() {
  try {
    const response = await fetch("/api/catalog");
    if (!response.ok) throw new Error(`Catalog request failed (${response.status}).`);
    const catalog = await response.json();
    if (!Array.isArray(catalog.talent) || !Array.isArray(catalog.wallets) || typeof catalog.legacyImportComplete !== "boolean") {
      throw new Error("The shared catalog response is invalid.");
    }
    if (!catalog.legacyImportComplete && localStorage.getItem(STORAGE_KEYS.talent)) {
      renderTalent();
      return;
    }
    talent = catalog.talent;
    wallets = catalog.wallets;
    if (catalog.legacyImportComplete) {
      try {
        saveStorage(STORAGE_KEYS.talent, talent);
        saveStorage(STORAGE_KEYS.wallets, wallets);
      } catch (error) {
        console.error("Shared catalog loaded, but the browser cache could not be updated.", error);
      }
    }
    renderTalent();
  } catch (error) {
    console.error("Unable to load the shared talent catalog.", error);
    showToast("The shared talent list is unavailable. Showing cached profiles for now.");
    renderTalent();
  }
}

function openModal(markup) {
  modalContent.innerHTML = markup;
  modalBackdrop.hidden = false;
  document.body.style.overflow = "hidden";
  document.querySelector("#modal-close").focus();
}

function closeModal() {
  modalBackdrop.hidden = true;
  document.body.style.overflow = "";
  selectedService = null;
  currentRequest = null;
  savedRequest = null;
}

function hideLoadingScreen() {
  const loadingScreen = document.querySelector("#loading-screen");
  if (!loadingScreen) return;
  document.querySelector("#public-view").setAttribute("aria-busy", "false");
  loadingScreen.classList.add("is-hidden");
  window.setTimeout(() => loadingScreen.remove(), 350);
}

function showProfile(person) {
  selectedTalent = person;
  const options = person.services.map((serviceId) => {
    const service = serviceFor(serviceId);
    if (!service) return "";
    return `<button type="button" class="service-option" data-service="${safeText(serviceId)}"><span><strong>${safeText(service.title)}</strong><small>${safeText(service.description)}</small></span><span class="service-meta">View details</span><span class="service-arrow" aria-hidden="true">↗</span></button>`;
  }).join("");
  const foundation = person.foundation
    ? `<div class="service-notice"><strong>${safeText(person.foundation)}</strong><br>${safeText(serviceFor("foundation").description)}</div>`
    : "";
  openModal(`
    <div class="profile-top">
      <img class="profile-image" src="${safeText(person.image || placeholderImage)}" alt="Portrait of ${safeText(person.name)}">
      <div><p class="eyebrow">${safeText(person.category)} · ${safeText(person.location)}</p><h2 id="modal-title">${safeText(person.name)}</h2><p class="profile-role">${safeText(person.role)}</p></div>
    </div>
    <p class="profile-bio">${safeText(person.bio || "A little more about this artist is coming soon.")}</p>
    <p class="eyebrow">Make it a moment</p>
    <div class="service-list">${options || '<p class="modal-lead">No experiences are available just yet. Check back soon.</p>'}</div>
    ${foundation}
  `);
}

function showBookingForm(serviceId, savedDetails = {}) {
  selectedService = serviceId;
  const service = serviceFor(serviceId);
  const extraField = serviceId === "show"
    ? `<div class="form-field"><label for="request-date">Event date</label><input id="request-date" name="date" type="date" required value="${safeText(savedDetails.date || "")}"></div><div class="form-field"><label for="request-city">Event city</label><input id="request-city" name="city" type="text" placeholder="e.g. New York" required value="${safeText(savedDetails.city || "")}"></div>`
    : serviceId === "meet"
      ? `<div class="form-field"><label for="request-date">Preferred date</label><input id="request-date" name="date" type="date" required value="${safeText(savedDetails.date || "")}"></div><div class="form-field"><label for="request-guests">Number of guests</label><input id="request-guests" name="guests" type="number" min="1" max="10" value="${safeText(savedDetails.guests || "1")}" required></div>`
      : serviceId === "fan"
        ? `<div class="form-field"><label for="request-quantity">Fan cards</label><input id="request-quantity" name="quantity" type="number" min="1" max="10" value="${safeText(savedDetails.quantity || "1")}" required></div><div class="form-field"><label for="request-note">Personalisation</label><input id="request-note" name="note" type="text" placeholder="Optional name or note" value="${safeText(savedDetails.note || "")}"></div>`
        : `<div class="form-field full"><label for="request-amount">Donation amount (USD)</label><input id="request-amount" name="amount" type="number" min="1" step="1" placeholder="e.g. 25" required value="${safeText(savedDetails.amount || "")}"></div>`;
  const priceNote = serviceId === "foundation"
    ? ""
    : `<div class="price-note"><span>Estimated total</span><strong id="booking-estimate">${money(servicePrice(selectedTalent, serviceId))}</strong></div>`;
  openModal(`
    <p class="eyebrow">${safeText(selectedTalent.name)} · ${safeText(service.title)}</p>
    <h2 id="modal-title">Let's make it <em>happen.</em></h2>
    <p class="modal-lead">${safeText(service.description)} Share a few details to get started.</p>
    <form id="booking-form">
      <div class="form-grid">
        <div class="form-field"><label for="fan-name">Your name</label><input id="fan-name" name="name" autocomplete="name" required value="${safeText(savedDetails.name || "")}"></div>
        <div class="form-field"><label for="fan-email">Email address</label><input id="fan-email" name="email" type="email" autocomplete="email" required value="${safeText(savedDetails.email || "")}"></div>
        <div class="form-field full"><label for="fan-phone">Phone number</label><input id="fan-phone" name="phone" type="tel" autocomplete="tel" required value="${safeText(savedDetails.phone || "")}"></div>
        ${extraField}
        <div class="form-field full"><label for="request-message">Anything else we should know? <span>(optional)</span></label><textarea id="request-message" name="message" placeholder="Tell us what you have in mind">${safeText(savedDetails.message || "")}</textarea></div>
      </div>
      ${priceNote}
      <button class="button button-dark form-submit" type="submit">Continue to payment <span aria-hidden="true">→</span></button>
    </form>
  `);
  if (savedDetails.quantity) {
    const estimate = document.querySelector("#booking-estimate");
    if (estimate) estimate.textContent = money(servicePrice(selectedTalent, serviceId) * Math.max(1, Number(savedDetails.quantity) || 1));
  }
}

function showPayment(request) {
  currentRequest = request;
  savedRequest = { ...request, details: { ...(request.details || {}) } };
  selectedService = request.service;
  const service = serviceFor(request.service);
  const walletOptions = wallets.map((wallet, index) => `
    <div class="wallet-choice">
      <label class="wallet-select">
        <input type="radio" name="walletId" value="${safeText(wallet.id)}" ${index === 0 ? "checked" : ""}>
        <span class="wallet-details">
          <strong>${safeText(wallet.currency)} <small>${safeText(wallet.network)}</small></strong>
          <code>${safeText(wallet.address)}</code>
        </span>
      </label>
      <button class="wallet-copy" type="button" data-copy-wallet="${safeText(wallet.id)}" aria-label="Copy ${safeText(wallet.currency)} wallet address">Copy address</button>
    </div>
  `).join("");
  const noWallets = wallets.length === 0;
  openModal(`
    <p class="eyebrow">Checkout · ${safeText(request.reference)}</p>
    <h2 id="modal-title">Choose a <em>payment method.</em></h2>
    <p class="modal-lead">Review your request and choose how you'd like to complete payment.</p>
    <div class="checkout-summary">
      <div><span>Experience</span><strong>${safeText(service.title)}</strong></div>
      <div><span>For</span><strong>${safeText(request.personName)}</strong></div>
      <div class="checkout-total"><span>Total due</span><strong>${money(request.amount)}</strong></div>
    </div>
    <form id="payment-form">
      <p class="payment-section-label">Payment options</p>
      <div class="payment-methods">
        <label class="payment-choice">
          <input type="radio" name="payment" value="bank">
          <span class="method-icon" aria-hidden="true">↗</span>
          <span><strong>Bank transfer</strong><small>Continue with a direct bank payment.</small></span>
          <span class="method-tag">Bank</span>
        </label>
        <label class="payment-choice">
          <input type="radio" name="payment" value="card">
          <span class="method-icon" aria-hidden="true">▰</span>
          <span><strong>Credit or debit card</strong><small>Continue with your preferred card.</small></span>
          <span class="method-tag">Card</span>
        </label>
        <label class="payment-choice">
          <input type="radio" name="payment" value="crypto">
          <span class="method-icon" aria-hidden="true">₿</span>
          <span><strong>Cryptocurrency</strong><small>Pay to a management wallet and submit the transaction reference.</small></span>
          <span class="method-tag">Crypto</span>
        </label>
      </div>
      <div id="payment-guidance" class="payment-guidance" role="status" hidden></div>
      <div id="crypto-details" hidden>
        <p class="payment-section-label">Choose a wallet</p>
        ${noWallets
          ? '<div class="inline-alert">Management has not added any crypto wallet addresses yet. Please choose another method or contact management.</div>'
          : `<div class="wallet-options">${walletOptions}</div>
            <div class="form-field crypto-reference-field"><label for="tx-reference">Transaction ID or hash</label><input id="tx-reference" name="txReference" type="text" placeholder="Enter your transaction reference" autocomplete="off"></div>
            <p class="field-hint">Your request will remain pending while management verifies the transaction manually.</p>`}
      </div>
      <div id="payment-error" class="inline-alert" role="alert" hidden></div>
      <div class="payment-actions">
        <button class="button button-secondary back-to-booking" type="button">← Back to booking</button>
        <button class="button button-dark form-submit" id="pay-submit" type="submit" disabled>Choose a payment method</button>
      </div>
    </form>
  `);
}

function makeReference() {
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `NB-${stamp}-${rand}`;
}

async function createPendingRequest(request) {
  const response = await fetch("/api/requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request })
  });
  let result = {};
  try {
    result = await response.json();
  } catch (error) {
    console.error("Unable to read request response.", error);
  }
  if (!response.ok) {
    throw new Error(result.error || `Request could not be saved (${response.status}).`);
  }
  return result;
}

function managementEmailHref(request) {
  const recipient = MANAGEMENT_EMAIL.split("@").map((part) => encodeURIComponent(part)).join("@");
  const subject = `Payment details for ${request.reference}`;
  const body = `Hello,\n\nI have a pending ${serviceFor(request.service).title} request for ${request.personName}.\nReference: ${request.reference}\nAmount: ${money(request.amount)}\n\nPlease send me the payment details so I can complete payment.\n\nThank you,\n${request.customerName}`;
  return `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function showPending(request, emailNeeded = false, notificationSent = false) {
  const emailHref = managementEmailHref(request);
  const emailStatus = notificationSent
    ? `A status update was sent to <strong>${safeText(request.email)}</strong>.`
    : `We couldn't send a status email to <strong>${safeText(request.email)}</strong>.`;
  const detail = emailNeeded
    ? `<div class="inline-alert">Your request is saved as pending. ${emailStatus} Complete your ${request.paymentMethod === "bank" ? "bank transfer" : "card"} payment with management by email; the request will stay pending until the team confirms or rejects it.</div>
       <a class="button button-dark form-submit email-action" href="${safeText(emailHref)}">Open email to management <span aria-hidden="true">↗</span></a>`
    : `<div class="inline-alert">Your request is pending while management reviews the transaction reference. ${emailStatus}</div>
       ${notificationSent ? "" : `<a class="button button-dark form-submit email-action" href="${safeText(emailHref)}">Contact management by email <span aria-hidden="true">↗</span></a>`}`;
  openModal(`
    <div class="success-mark" aria-hidden="true">✓</div>
    <p class="eyebrow">Request received</p>
    <h2 id="modal-title">You're on the <em>list.</em></h2>
    <p class="modal-lead">We've saved your ${safeText(serviceFor(request.service).title.toLowerCase())} request for ${safeText(request.personName)}.</p>
    <div class="reference-code">${safeText(request.reference)}</div>
    ${detail}
    <button class="button button-dark form-submit" type="button" id="done-button">Done <span aria-hidden="true">✓</span></button>
  `);
}

talentGrid.addEventListener("click", (event) => {
  const card = event.target.closest("[data-person]");
  if (card) showProfile(talent.find((person) => person.id === card.dataset.person));
});
talentGrid.addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-person]")) {
    event.preventDefault();
    showProfile(talent.find((person) => person.id === event.target.dataset.person));
  }
});
document.querySelector("#category-filters").addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  activeFilter = button.dataset.filter;
  document.querySelectorAll(".filter-chip").forEach((chip) => chip.classList.toggle("is-active", chip === button));
  renderTalent();
});
talentSearch.addEventListener("input", renderTalent);
document.querySelector("#modal-close").addEventListener("click", closeModal);
modalBackdrop.addEventListener("click", (event) => { if (event.target === modalBackdrop) closeModal(); });
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !modalBackdrop.hidden) closeModal();
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    talentSearch.focus();
    document.querySelector("#talent").scrollIntoView({ behavior: "smooth" });
  }
});
document.querySelector("#menu-toggle").addEventListener("click", (event) => {
  const nav = document.querySelector(".main-nav");
  const open = nav.classList.toggle("is-open");
  event.currentTarget.setAttribute("aria-expanded", String(open));
});
document.querySelector(".main-nav").addEventListener("click", (event) => {
  if (event.target.closest("a")) {
    document.querySelector(".main-nav").classList.remove("is-open");
    document.querySelector("#menu-toggle").setAttribute("aria-expanded", "false");
  }
});

modalContent.addEventListener("click", async (event) => {
  const copyButton = event.target.closest("[data-copy-wallet]");
  if (copyButton) {
    event.preventDefault();
    await copyWalletAddress(copyButton.dataset.copyWallet);
    return;
  }
  const serviceButton = event.target.closest("[data-service]");
  if (serviceButton) showBookingForm(serviceButton.dataset.service);
  if (event.target.closest("#done-button")) closeModal();
  // Handle "Back to booking" button
  const backButton = event.target.closest(".back-to-booking");
  if (backButton) {
    event.preventDefault();
    if (savedRequest) {
      const person = talent.find((entry) => entry.id === savedRequest.personId);
      if (person) selectedTalent = person;
      showBookingForm(savedRequest.service, savedRequest.details || {});
    }
    return;
  }
});
modalContent.addEventListener("change", (event) => {
  if (event.target.name === "payment") {
    const isCrypto = event.target.value === "crypto";
    const cryptoDetails = document.querySelector("#crypto-details");
    const guidance = document.querySelector("#payment-guidance");
    const submitButton = document.querySelector("#pay-submit");
    const hasWallets = modalContent.querySelector('input[name="walletId"]') !== null;
    const txReferenceField = modalContent.querySelector("#tx-reference");
    cryptoDetails.hidden = !isCrypto;
    if (txReferenceField) txReferenceField.required = isCrypto && hasWallets;
    guidance.hidden = isCrypto;
    submitButton.disabled = isCrypto && !hasWallets;
    if (isCrypto) {
      submitButton.textContent = hasWallets ? "Submit crypto reference →" : "Crypto wallets not available";
    } else {
      const methodName = event.target.value === "bank" ? "bank transfer" : "card payment";
      guidance.textContent = `Online ${methodName} checkout isn't active yet. Continue to email management; your request will stay pending until payment is confirmed.`;
      submitButton.textContent = "Continue by email →";
    }
  }
});
modalContent.addEventListener("input", (event) => {
  if (event.target.id !== "request-quantity") return;
  const amount = servicePrice(selectedTalent, selectedService) * Math.max(1, Number(event.target.value) || 1);
  document.querySelector("#booking-estimate").textContent = money(amount);
});
modalContent.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.id === "booking-form") {
    const values = Object.fromEntries(new FormData(form).entries());
    const multiplier = selectedService === "fan" ? Math.max(1, Number(values.quantity)) : 1;
    const amount = selectedService === "foundation" ? Number(values.amount) : servicePrice(selectedTalent, selectedService) * multiplier;
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast("Please enter a valid amount.");
      return;
    }
    // Reuse existing reference if we already have a saved request
    const reference = savedRequest?.reference || makeReference();
    const request = {
      reference, customerName: values.name.trim(), email: values.email.trim(),
      phone: values.phone.trim(), personId: selectedTalent.id, personName: selectedTalent.name,
      service: selectedService, amount, details: values, status: "Draft"
    };
    showPayment(request);
    return;
  }
  if (form.id === "payment-form") {
    const paymentMethod = new FormData(form).get("payment");
    const txReference = String(new FormData(form).get("txReference") || "").trim();
    if (!paymentMethod) {
      showToast("Choose a payment method to continue.");
      return;
    }
    if (paymentMethod === "crypto" && !txReference) {
      const field = form.querySelector("#tx-reference");
      if (!field) {
        showToast("Management has not added a crypto wallet yet.");
        return;
      }
      field.setCustomValidity("Add your payment reference to continue.");
      field.reportValidity();
      field.addEventListener("input", () => field.setCustomValidity(""), { once: true });
      return;
    }
    if (paymentMethod === "crypto") {
      const walletId = new FormData(form).get("walletId");
      const wallet = wallets.find((entry) => entry.id === walletId);
      if (!wallet) {
        showToast("Choose a listed crypto wallet.");
        return;
      }
      currentRequest.wallet = { currency: wallet.currency, network: wallet.network, address: wallet.address };
    }
    const request = currentRequest;
    request.paymentMethod = paymentMethod;
    request.txReference = txReference;
    const submitButton = form.querySelector("#pay-submit");
    const errorMessage = form.querySelector("#payment-error");
    submitButton.disabled = true;
    submitButton.textContent = "Saving your request…";
    errorMessage.hidden = true;
    try {
      const result = await createPendingRequest(request);
      Object.assign(request, result.request);
      if (!modalBackdrop.hidden && currentRequest === request) {
        showPending(request, paymentMethod !== "crypto", result.emailSent === true);
      }
    } catch (error) {
      console.error("Unable to save fan request.", error);
      errorMessage.textContent = error.message || "Your request couldn't be saved. Please try again.";
      errorMessage.hidden = false;
      submitButton.disabled = false;
      submitButton.textContent = paymentMethod === "crypto" ? "Submit crypto reference →" : "Continue by email →";
    }
  }
});

document.querySelector("#current-year").textContent = new Date().getFullYear();
renderTalent();
loadCatalog();
window.requestAnimationFrame(hideLoadingScreen);
