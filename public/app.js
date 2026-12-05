const {
  storageKeys: STORAGE_KEYS,
  managementEmail: MANAGEMENT_EMAIL,
  demoWallet: DEMO_WALLET,
  placeholderImage,
  initialTalent,
  services
} = window.NorthbridgeData;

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
const requests = readStorage(STORAGE_KEYS.requests, []);
let activeFilter = "All";
let selectedTalent = null;
let selectedService = null;
let currentRequest = null;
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

function serviceFor(id) {
  return services[id];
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
}

function showProfile(person) {
  selectedTalent = person;
  const options = person.services.map((serviceId) => {
    const service = serviceFor(serviceId);
    if (!service) return "";
    return `<button type="button" class="service-option" data-service="${safeText(serviceId)}"><span><strong>${safeText(service.title)}</strong><small>${safeText(service.description)}</small></span><span class="service-price">${safeText(service.priceLabel)}</span><span class="service-arrow" aria-hidden="true">↗</span></button>`;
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

function showBookingForm(serviceId) {
  selectedService = serviceId;
  const service = serviceFor(serviceId);
  const extraField = serviceId === "show"
    ? `<div class="form-field"><label for="request-date">Event date</label><input id="request-date" name="date" type="date" required></div><div class="form-field"><label for="request-city">Event city</label><input id="request-city" name="city" type="text" placeholder="e.g. New York" required></div>`
    : serviceId === "meet"
      ? `<div class="form-field"><label for="request-date">Preferred date</label><input id="request-date" name="date" type="date" required></div><div class="form-field"><label for="request-guests">Number of guests</label><input id="request-guests" name="guests" type="number" min="1" max="10" value="1" required></div>`
      : serviceId === "fan"
        ? `<div class="form-field"><label for="request-quantity">Fan cards</label><input id="request-quantity" name="quantity" type="number" min="1" max="10" value="1" required></div><div class="form-field"><label for="request-note">Personalisation</label><input id="request-note" name="note" type="text" placeholder="Optional name or note"></div>`
        : `<div class="form-field full"><label for="request-amount">Donation amount (USD)</label><input id="request-amount" name="amount" type="number" min="1" step="1" placeholder="e.g. 25" required></div>`;
  openModal(`
    <p class="eyebrow">${safeText(selectedTalent.name)} · ${safeText(service.title)}</p>
    <h2 id="modal-title">Let's make it <em>happen.</em></h2>
    <p class="modal-lead">${safeText(service.description)} Share a few details to get started.</p>
    <form id="booking-form">
      <div class="form-grid">
        <div class="form-field"><label for="fan-name">Your name</label><input id="fan-name" name="name" autocomplete="name" required></div>
        <div class="form-field"><label for="fan-email">Email address</label><input id="fan-email" name="email" type="email" autocomplete="email" required></div>
        <div class="form-field full"><label for="fan-phone">Phone number</label><input id="fan-phone" name="phone" type="tel" autocomplete="tel" required></div>
        ${extraField}
        <div class="form-field full"><label for="request-message">Anything else we should know? <span>(optional)</span></label><textarea id="request-message" name="message" placeholder="Tell us what you have in mind"></textarea></div>
      </div>
      <button class="button button-dark form-submit" type="submit">Continue to payment <span aria-hidden="true">→</span></button>
    </form>
  `);
}

function showPayment(request) {
  currentRequest = request;
  const service = serviceFor(request.service);
  openModal(`
    <p class="eyebrow">Almost there · ${safeText(request.reference)}</p>
    <h2 id="modal-title">Choose how to <em>pay.</em></h2>
    <p class="modal-lead">Your request for ${safeText(request.personName)} will be held for management review.</p>
    <div class="payment-summary"><span>${safeText(service.title)}</span><strong>${money(request.amount)}</strong></div>
    <form id="payment-form">
      <label class="payment-choice"><input type="radio" name="payment" value="bank" checked><span><strong>Bank transfer</strong><small>We'll email you the payment details to complete your transfer.</small></span></label>
      <label class="payment-choice"><input type="radio" name="payment" value="card"><span><strong>Debit card</strong><small>Card payments are currently unavailable. We'll help you by email.</small></span></label>
      <label class="payment-choice"><input type="radio" name="payment" value="crypto"><span><strong>Crypto</strong><small>Continue with an on-site crypto payment request.</small></span></label>
      <div id="crypto-details" hidden>
        <div class="inline-alert">Crypto checkout is in demo mode. A verified wallet and payment gateway must be configured before real funds can be accepted.</div>
        <div class="crypto-address">${safeText(DEMO_WALLET)}</div>
        <div class="form-field"><label for="tx-reference">Transaction reference / hash</label><input id="tx-reference" name="txReference" type="text" placeholder="Add your transfer reference" autocomplete="off"></div>
      </div>
      <div id="payment-error" class="inline-alert" hidden></div>
      <button class="button button-dark form-submit" id="pay-submit" type="submit">Submit request for review <span aria-hidden="true">→</span></button>
    </form>
  `);
}

function makeReference() {
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `NB-${stamp}-${rand}`;
}

function finishRequest(request, paymentMethod, txReference) {
  request.paymentMethod = paymentMethod;
  request.txReference = txReference || "";
  request.status = "Pending";
  request.createdAt = new Date().toISOString();
  requests.unshift(request);
  saveStorage(STORAGE_KEYS.requests, requests);
}

function showPending(request, emailNeeded = false) {
  const detail = emailNeeded
    ? `<div class="inline-alert">Bank and debit card payments aren't available on the website right now. Email <a href="mailto:${MANAGEMENT_EMAIL}?subject=${encodeURIComponent(`Payment details for ${request.reference}`)}&body=${encodeURIComponent(`Hello,\\n\\nI have a pending ${serviceFor(request.service).title} request for ${request.personName}.\\nReference: ${request.reference}\\nAmount: ${money(request.amount)}\\n\\nPlease send me the payment details.\\n\\nThank you,\\n${request.customerName}`)}">${MANAGEMENT_EMAIL}</a> to arrange payment. Your request will stay pending until management reviews it.</div>`
    : `<div class="inline-alert">Your request is waiting for management to verify the payment reference. You'll hear from us at <strong>${safeText(request.email)}</strong> once it's reviewed.</div>`;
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

modalContent.addEventListener("click", (event) => {
  const serviceButton = event.target.closest("[data-service]");
  if (serviceButton) showBookingForm(serviceButton.dataset.service);
  if (event.target.closest("#done-button")) closeModal();
});
modalContent.addEventListener("change", (event) => {
  if (event.target.name === "payment") {
    const isCrypto = event.target.value === "crypto";
    document.querySelector("#crypto-details").hidden = !isCrypto;
    document.querySelector("#payment-error").hidden = true;
    document.querySelector("#pay-submit").textContent = isCrypto ? "Submit crypto reference" : "Submit request for review →";
  }
});
modalContent.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.id === "booking-form") {
    const values = Object.fromEntries(new FormData(form).entries());
    const multiplier = selectedService === "fan" ? Math.max(1, Number(values.quantity)) : 1;
    const amount = selectedService === "foundation" ? Number(values.amount) : serviceFor(selectedService).price * multiplier;
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast("Please enter a valid amount.");
      return;
    }
    const request = {
      reference: makeReference(), customerName: values.name.trim(), email: values.email.trim(),
      phone: values.phone.trim(), personId: selectedTalent.id, personName: selectedTalent.name,
      service: selectedService, amount, details: values, status: "Draft"
    };
    showPayment(request);
    return;
  }
  if (form.id === "payment-form") {
    const paymentMethod = new FormData(form).get("payment");
    const txReference = String(new FormData(form).get("txReference") || "").trim();
    if (paymentMethod === "crypto" && !txReference) {
      const field = form.querySelector("#tx-reference");
      field.setCustomValidity("Add your payment reference to continue.");
      field.reportValidity();
      field.addEventListener("input", () => field.setCustomValidity(""), { once: true });
      return;
    }
    finishRequest(currentRequest, paymentMethod, txReference);
    showPending(currentRequest, paymentMethod !== "crypto");
  }
});

document.querySelector("#current-year").textContent = new Date().getFullYear();
renderTalent();
