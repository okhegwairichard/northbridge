const {
  storageKeys,
  initialTalent,
  placeholderImage,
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

function saveStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`Unable to save ${key} to local storage.`, error);
    showToast("Couldn't save changes in this browser. Check storage settings.");
    throw error;
  }
}

function safeText(value) {
  const node = document.createElement("span");
  node.textContent = String(value ?? "");
  return node.innerHTML;
}

function money(amount) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(amount);
}

let talent = readStorage(storageKeys.talent, initialTalent);
const requests = readStorage(storageKeys.requests, []);
let toastTimer;

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2800);
}

function renderAdmin() {
  const pending = requests.filter((request) => request.status === "Pending");
  const confirmed = requests.filter((request) => request.status === "Confirmed");
  document.querySelector("#admin-stats").innerHTML = `
    <div class="stat-cell"><span class="stat-value">${talent.length}</span><span class="stat-label">On the roster</span></div>
    <div class="stat-cell"><span class="stat-value">${pending.length}</span><span class="stat-label">Awaiting review</span></div>
    <div class="stat-cell"><span class="stat-value">${confirmed.length}</span><span class="stat-label">Confirmed</span></div>
  `;
  document.querySelector("#empty-admin").hidden = requests.length > 0;
  document.querySelector("#request-list").innerHTML = requests.map((request) => {
    const service = services[request.service];
    const stateClass = request.status === "Confirmed" ? "is-confirmed" : request.status === "Rejected" ? "is-rejected" : "";
    const actions = request.status === "Pending"
      ? `<button type="button" class="small-button approve" data-review="Confirmed" data-request="${safeText(request.reference)}">Confirm</button><button type="button" class="small-button" data-review="Rejected" data-request="${safeText(request.reference)}">Reject</button>`
      : "";
    return `<article class="request-card">
      <div class="request-person"><strong>${safeText(request.customerName)}</strong><span>${safeText(request.email)} · ${safeText(request.reference)}</span></div>
      <div class="request-service"><strong>${safeText(request.personName)} · ${safeText(service?.title || request.service)}</strong><span>${money(request.amount)} · ${safeText(request.paymentMethod || "Unspecified")}</span></div>
      <span class="request-date">${new Date(request.createdAt).toLocaleDateString()}</span>
      <span class="request-status ${stateClass}">${safeText(request.status)}</span>
      <div class="request-actions">${actions}</div>
    </article>`;
  }).join("");
  document.querySelector("#admin-roster").innerHTML = talent.map((person) => `
    <div class="roster-row">
      <img class="roster-thumb" src="${safeText(person.image || placeholderImage)}" alt="">
      <strong>${safeText(person.name)}</strong>
      <span>${safeText(person.category)}</span>
      <span>${person.services.length} experiences</span>
      <button type="button" class="small-button" data-remove="${safeText(person.id)}">Remove</button>
    </div>
  `).join("");
}

document.querySelector("#add-talent-open").addEventListener("click", () => {
  document.querySelector("#add-talent-panel").hidden = false;
  document.querySelector("#artist-name").focus();
});
document.querySelector("#add-talent-close").addEventListener("click", () => {
  document.querySelector("#add-talent-panel").hidden = true;
});

document.querySelector("#talent-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  const name = String(values.name).trim();
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `talent-${Date.now()}`;
  const error = document.querySelector("#talent-error");

  if (talent.some((person) => person.id === id)) {
    error.textContent = "A talent with that name is already on the roster.";
    error.hidden = false;
    return;
  }

  const selectedServices = Array.from(form.querySelectorAll('input[name="services"]:checked')).map((input) => input.value);
  const foundation = String(values.foundation || "").trim();
  if (foundation && !selectedServices.includes("foundation")) selectedServices.push("foundation");
  if (selectedServices.length === 0) {
    error.textContent = "Choose at least one experience.";
    error.hidden = false;
    return;
  }

  const person = {
    id,
    name,
    category: values.category,
    role: String(values.role).trim(),
    location: String(values.location).trim(),
    image: String(values.image || "").trim() || placeholderImage,
    bio: String(values.bio).trim(),
    services: selectedServices,
    foundation
  };
  talent.unshift(person);
  saveStorage(storageKeys.talent, talent);
  form.reset();
  error.hidden = true;
  document.querySelector("#add-talent-panel").hidden = true;
  renderAdmin();
  showToast(`${person.name} is on the roster.`);
});

document.querySelector("#request-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review]");
  if (!button) return;
  const request = requests.find((entry) => entry.reference === button.dataset.request);
  if (!request || request.status !== "Pending") return;
  request.status = button.dataset.review;
  saveStorage(storageKeys.requests, requests);
  renderAdmin();
  showToast(`Request ${request.status.toLowerCase()}.`);
});

document.querySelector("#admin-roster").addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove]");
  if (!button) return;
  const person = talent.find((entry) => entry.id === button.dataset.remove);
  if (!person || !window.confirm(`Remove ${person.name} from the roster?`)) return;
  talent = talent.filter((entry) => entry.id !== person.id);
  saveStorage(storageKeys.talent, talent);
  renderAdmin();
  showToast(`${person.name} was removed.`);
});

document.querySelector("#current-year").textContent = new Date().getFullYear();
renderAdmin();
