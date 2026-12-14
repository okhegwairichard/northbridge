const {
  storageKeys,
  initialTalent,
  placeholderImage,
  services
} = window.NorthbridgeData;
const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1200;

function clearCachedRequests() {
  try {
    localStorage.removeItem(storageKeys.requests);
  } catch (error) {
    console.error("Unable to clear old fan request data from this browser.", error);
  }
}

clearCachedRequests();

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

function explorerUrl(network) {
  const label = String(network || "").toLowerCase();
  if (label.includes("bitcoin")) return "https://mempool.space/tx/";
  if (label.includes("solana")) return "https://solscan.io/tx/";
  if (label.includes("tron")) return "https://tronscan.org/#/transaction/";
  return "https://etherscan.io/tx/";
}

function transactionLink(network, txReference) {
  const hash = String(txReference || "").trim();
  if (!hash) return "";
  const url = `${explorerUrl(network)}${encodeURIComponent(hash)}`;
  return `<a class="tx-explorer-link" href="${safeText(url)}" target="_blank" rel="noopener noreferrer">View on explorer ↗</a>`;
}

async function responseError(response) {
  let payload = {};
  try {
    payload = await response.json();
  } catch (error) {
    console.error("Unable to read management API response.", error);
  }
  return payload.error || `Request failed (${response.status}).`;
}

let talent = readStorage(storageKeys.talent, initialTalent);
const requests = [];
let wallets = readStorage(storageKeys.wallets, []);
let toastTimer;
let imagePreviewUrl = "";

function optimizeImage(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return Promise.reject(new Error("Choose a JPEG, PNG, or WebP image."));
  }
  if (file.size > MAX_IMAGE_SIZE) {
    return Promise.reject(new Error("Choose an image smaller than 10 MB."));
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    const releaseUrl = () => URL.revokeObjectURL(objectUrl);
    image.onload = () => {
      try {
        const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("This browser couldn't prepare the selected image.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((optimized) => {
          releaseUrl();
          if (!optimized) {
            reject(new Error("This browser couldn't prepare the selected image."));
            return;
          }
          resolve(optimized);
        }, "image/jpeg", 0.8);
      } catch (error) {
        releaseUrl();
        reject(error instanceof Error ? error : new Error("The selected image couldn't be processed."));
      }
    };
    image.onerror = () => {
      releaseUrl();
      reject(new Error("The selected file couldn't be read as an image."));
    };
    image.src = objectUrl;
  });
}

function clearImagePreview() {
  if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
  imagePreviewUrl = "";
  const preview = document.querySelector("#image-preview");
  preview.removeAttribute("src");
  preview.hidden = true;
}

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
    const emailStatus = request.redactedAt ? "Data redacted" : request.emailNotifications?.[request.status] || "Not sent";
    const stateClass = request.status === "Confirmed" ? "is-confirmed" : request.status === "Rejected" ? "is-rejected" : "";
    const reviewActions = request.status === "Pending"
      ? `<button type="button" class="small-button approve" data-review="Confirmed" data-request="${safeText(request.reference)}">Confirm</button><button type="button" class="small-button" data-review="Rejected" data-request="${safeText(request.reference)}">Reject</button>`
      : "";
    const retryAction = !request.redactedAt && (emailStatus === "Failed" || emailStatus === "Not sent" || emailStatus === "Sending")
      ? `<button type="button" class="small-button" data-retry-email="${safeText(request.reference)}">Retry email</button>`
      : "";
    const privacyActions = `<a class="small-button" href="/api/admin/requests/${encodeURIComponent(request.reference)}/export" download>Export</a>
      ${request.redactedAt ? `<span class="redacted-label">Personal data redacted</span>` : `<button type="button" class="small-button" data-redact-request="${safeText(request.reference)}">Redact</button>`}
      <button type="button" class="small-button" data-erase-request="${safeText(request.reference)}">Erase</button>`;
    return `<article class="request-card">
      <div class="request-person"><strong>${request.redactedAt ? "Personal data redacted" : safeText(request.customerName)}</strong><span>${request.redactedAt ? "" : `${safeText(request.email)} · `}${safeText(request.reference)}</span></div>
      <div class="request-service">
        <strong>${safeText(request.personName)} · ${safeText(service?.title || request.service)}</strong>
        <span>${money(request.amount)} · ${safeText(request.paymentMethod || "Unspecified")}</span>
        <span class="email-status is-${emailStatus.toLowerCase().replace(/[^a-z]+/g, "-")}">Fan email: ${safeText(emailStatus)}</span>
        ${request.wallet ? `<span>${safeText(request.wallet.currency)} · ${safeText(request.wallet.network)} · ${safeText(request.wallet.address)}</span>` : ""}
        ${request.txReference ? `<span>Transaction reference: ${safeText(request.txReference)}</span>${transactionLink(request.wallet?.network, request.txReference)}` : ""}
      </div>
      <span class="request-date">${new Date(request.createdAt).toLocaleDateString()}</span>
      <span class="request-status ${stateClass}">${safeText(request.status)}</span>
      <div class="request-actions">${reviewActions}${retryAction}${privacyActions}</div>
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
  renderWallets();
}

async function adminApiRequest(path, options = {}) {
  const response = await fetch(path, { credentials: "same-origin", ...options });
  let payload = {};
  try {
    payload = await response.json();
  } catch (error) {
    console.error("Unable to read management API response.", error);
  }
  if (!response.ok) {
    if (response.status === 401) setAdminSignedIn(false);
    throw new Error(payload.error || `Request failed (${response.status}).`);
  }
  return payload;
}

async function uploadPortrait(file, talentId) {
  const optimizedImage = await optimizeImage(file);
  const formData = new FormData();
  formData.append("image", optimizedImage, `${talentId}.jpg`);
  const uploaded = await adminApiRequest("/api/admin/images", {
    method: "POST",
    body: formData
  });
  if (typeof uploaded.secureUrl !== "string" || typeof uploaded.publicId !== "string") {
    throw new Error("Cloudinary returned an invalid portrait upload result.");
  }
  return { image: uploaded.secureUrl, imagePublicId: uploaded.publicId };
}

async function deletePortrait(publicId) {
  await adminApiRequest("/api/admin/images", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ publicId })
  });
}

async function refreshCatalog() {
  try {
    let catalog = await adminApiRequest("/api/admin/catalog");
    if (!catalog.legacyImportComplete) {
      const existingProfiles = new Map(catalog.talent.map((person) => [person.id, person]));
      const legacyTalent = [];
      for (const person of talent) {
        const existingProfile = existingProfiles.get(person.id);
        if (existingProfile) {
          legacyTalent.push(existingProfile);
          continue;
        }
        if (typeof person.image === "string" && person.image.startsWith("data:image/")) {
          const imageResponse = await fetch(person.image);
          if (!imageResponse.ok) throw new Error("A browser-stored portrait could not be read for migration.");
          const imageBlob = await imageResponse.blob();
          const uploaded = await uploadPortrait(new File([imageBlob], `${person.id}.jpg`, { type: imageBlob.type }), person.id);
          legacyTalent.push({ ...person, ...uploaded });
        } else {
          legacyTalent.push(person);
        }
      }
      await adminApiRequest("/api/admin/catalog/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ talent: legacyTalent, wallets })
      });
      catalog = await adminApiRequest("/api/admin/catalog");
    }
    if (!Array.isArray(catalog.talent) || !Array.isArray(catalog.wallets)) {
      throw new Error("Management returned an invalid catalog.");
    }
    talent = catalog.talent;
    wallets = catalog.wallets;
    try {
      saveStorage(storageKeys.talent, talent);
      saveStorage(storageKeys.wallets, wallets);
    } catch (error) {
      console.error("MongoDB catalog loaded, but the local cache could not be updated.", error);
    }
    renderAdmin();
  } catch (error) {
    console.error("Unable to load the management catalog from MongoDB.", error);
    if (document.querySelector("#admin-login").hidden) {
      showToast(error.message || "Couldn't connect to MongoDB. Check the database server and .env settings.");
    }
  }
}

async function refreshRequests() {
  try {
    const savedRequests = await adminApiRequest("/api/admin/requests");
    if (!Array.isArray(savedRequests)) throw new Error("Management returned an invalid request list.");
    requests.length = 0;
    savedRequests.forEach((request) => requests.push(request));
    renderAdmin();
  } catch (error) {
    console.error("Unable to load requests from management.", error);
    if (!document.querySelector("#admin-login").hidden) return;
    showToast("Couldn't load requests from the server. Please refresh and try again.");
  }
}

function renderWallets() {
  document.querySelector("#empty-wallets").hidden = wallets.length > 0;
  document.querySelector("#wallet-list").innerHTML = wallets.map((wallet) => `
    <article class="wallet-row">
      <div>
        <strong>${safeText(wallet.currency)} · ${safeText(wallet.network)}</strong>
        <code>${safeText(wallet.address)}</code>
      </div>
      <button type="button" class="small-button" data-remove-wallet="${safeText(wallet.id)}">Remove</button>
    </article>
  `).join("");
}

document.querySelector("#add-talent-open").addEventListener("click", () => {
  document.querySelector("#add-talent-panel").hidden = false;
  document.querySelector("#artist-name").focus();
});
document.querySelector("#add-talent-close").addEventListener("click", () => {
  document.querySelector("#add-talent-panel").hidden = true;
});

const talentForm = document.querySelector("#talent-form");
const imageInput = document.querySelector("#artist-image");
const imagePreview = document.querySelector("#image-preview");
const talentError = document.querySelector("#talent-error");
const pricedServices = ["show", "meet", "fan"];

function updatePriceFields() {
  pricedServices.forEach((serviceId) => {
    const field = document.querySelector(`[data-price-field="${serviceId}"]`);
    const input = field.querySelector("input");
    const enabled = talentForm.querySelector(`input[name="services"][value="${serviceId}"]`).checked;
    field.hidden = !enabled;
    input.required = enabled;
  });
}

pricedServices.forEach((serviceId) => {
  talentForm.querySelector(`[name="price-${serviceId}"]`).value = String(services[serviceId].price);
});
updatePriceFields();
talentForm.addEventListener("change", (event) => {
  if (event.target.name === "services") updatePriceFields();
});

imageInput.addEventListener("change", () => {
  const file = imageInput.files[0];
  if (!file) {
    clearImagePreview();
    return;
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > MAX_IMAGE_SIZE) {
    clearImagePreview();
    talentError.textContent = file.size > MAX_IMAGE_SIZE
      ? "Choose an image smaller than 10 MB."
      : "Choose a JPEG, PNG, or WebP image.";
    talentError.hidden = false;
    imageInput.value = "";
    return;
  }
  if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
  imagePreviewUrl = URL.createObjectURL(file);
  imagePreview.src = imagePreviewUrl;
  imagePreview.hidden = false;
  talentError.hidden = true;
});

talentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  const name = String(values.name).trim();
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `talent-${Date.now()}`;

  if (talent.some((person) => person.id === id)) {
    talentError.textContent = "A talent with that name is already on the roster.";
    talentError.hidden = false;
    return;
  }

  const selectedServices = Array.from(form.querySelectorAll('input[name="services"]:checked')).map((input) => input.value);
  const foundation = String(values.foundation || "").trim();
  if (foundation && !selectedServices.includes("foundation")) selectedServices.push("foundation");
  if (selectedServices.length === 0) {
    talentError.textContent = "Choose at least one experience.";
    talentError.hidden = false;
    return;
  }

  const prices = {};
  for (const serviceId of pricedServices) {
    if (!selectedServices.includes(serviceId)) continue;
    const price = Number(values[`price-${serviceId}`]);
    if (!Number.isFinite(price) || price <= 0) {
      talentError.textContent = `Enter a valid USD price for ${services[serviceId].title.toLowerCase()}.`;
      talentError.hidden = false;
      return;
    }
    prices[serviceId] = price;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  submitButton.textContent = imageInput.files[0] ? "Uploading portrait…" : "Adding profile…";
  let uploadedPortrait = null;
  let savedToDatabase = false;
  try {
    const portrait = imageInput.files[0] ? await uploadPortrait(imageInput.files[0], id) : null;
    uploadedPortrait = portrait;
    const person = {
      id,
      name,
      category: values.category,
      role: String(values.role).trim(),
      location: String(values.location).trim(),
      image: portrait?.image || placeholderImage,
      ...(portrait ? { imagePublicId: portrait.imagePublicId } : {}),
      bio: String(values.bio).trim(),
      services: selectedServices,
      foundation,
      prices
    };
    const result = await adminApiRequest("/api/admin/talent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ talent: person })
    });
    savedToDatabase = true;
    const updatedTalent = [result.talent, ...talent];
    talent = updatedTalent;
    try {
      saveStorage(storageKeys.talent, updatedTalent);
    } catch (error) {
      console.error("Talent profile saved to MongoDB, but the local cache could not be updated.", error);
    }
    form.reset();
    clearImagePreview();
    talentError.hidden = true;
    document.querySelector("#add-talent-panel").hidden = true;
    renderAdmin();
    showToast(`${person.name} is on the roster.`);
  } catch (error) {
    console.error("Unable to add talent profile.", error);
    if (uploadedPortrait && !savedToDatabase) {
      try {
        await deletePortrait(uploadedPortrait.imagePublicId);
      } catch (cleanupError) {
        console.error("Unable to clean up an unused Cloudinary portrait.", cleanupError);
      }
    }
    if (savedToDatabase) await refreshCatalog();
    talentError.textContent = error.name === "QuotaExceededError"
      ? "The profile is saved on the server, but this browser's cache is full."
      : error.message || "The profile couldn't be saved.";
    talentError.hidden = false;
  } finally {
    submitButton.disabled = false;
    submitButton.innerHTML = 'Add to the roster <span aria-hidden="true">→</span>';
  }
});

async function sendStatusNotification(request, status) {
  try {
    const result = await adminApiRequest(`/api/admin/requests/${encodeURIComponent(request.reference)}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });
    showToast(result.emailSkipped
      ? `Request ${status.toLowerCase()}; email skipped because personal data was redacted.`
      : result.emailSent
        ? `Fan emailed about the ${status.toLowerCase()} request.`
        : `Request ${status.toLowerCase()}; fan email failed. Check SMTP settings.`);
  } catch (error) {
    console.error(`Unable to email fan about ${status.toLowerCase()} request.`, error);
    showToast(error.message || "Request status couldn't be updated.");
  } finally {
    if (document.querySelector("#admin-login").hidden) await refreshRequests();
  }
}

document.querySelector("#request-list").addEventListener("click", async (event) => {
  const redactButton = event.target.closest("[data-redact-request]");
  if (redactButton) {
    const request = requests.find((entry) => entry.reference === redactButton.dataset.redactRequest);
    if (!request || !window.confirm(`Redact the personal and transaction data for request ${request.reference}?`)) return;
    redactButton.disabled = true;
    try {
      await adminApiRequest(`/api/admin/requests/${encodeURIComponent(request.reference)}/redact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      showToast("Personal and transaction data redacted.");
    } catch (error) {
      console.error("Unable to redact fan request data.", error);
      showToast(error.message || "Request data couldn't be redacted.");
    } finally {
      if (document.querySelector("#admin-login").hidden) await refreshRequests();
    }
    return;
  }

  const eraseButton = event.target.closest("[data-erase-request]");
  if (eraseButton) {
    const request = requests.find((entry) => entry.reference === eraseButton.dataset.eraseRequest);
    if (!request || !window.confirm(`Permanently erase request ${request.reference}? Provider backups may retain a copy until they expire.`)) return;
    eraseButton.disabled = true;
    try {
      await adminApiRequest(`/api/admin/requests/${encodeURIComponent(request.reference)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" }
      });
      showToast("Request data erased.");
    } catch (error) {
      console.error("Unable to erase fan request data.", error);
      showToast(error.message || "Request data couldn't be erased.");
    } finally {
      if (document.querySelector("#admin-login").hidden) await refreshRequests();
    }
    return;
  }

  const retryButton = event.target.closest("[data-retry-email]");
  if (retryButton) {
    const request = requests.find((entry) => entry.reference === retryButton.dataset.retryEmail);
    if (!request || !["Pending", "Confirmed", "Rejected"].includes(request.status)) return;
    retryButton.disabled = true;
    try {
      const result = await adminApiRequest(`/api/admin/requests/${encodeURIComponent(request.reference)}/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      showToast(result.emailSent ? "Fan email sent." : "Fan email failed. Check SMTP settings and retry.");
    } catch (error) {
      console.error("Unable to retry fan email.", error);
      showToast(error.message || "Fan email retry failed.");
    } finally {
      if (document.querySelector("#admin-login").hidden) await refreshRequests();
    }
    return;
  }
  const button = event.target.closest("[data-review]");
  if (!button) return;
  const request = requests.find((entry) => entry.reference === button.dataset.request);
  if (!request || request.status !== "Pending") return;
  button.disabled = true;
  await sendStatusNotification(request, button.dataset.review);
});

document.querySelector("#admin-roster").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-remove]");
  if (!button) return;
  const person = talent.find((entry) => entry.id === button.dataset.remove);
  if (!person || !window.confirm(`Remove ${person.name} from the roster?`)) return;
  button.disabled = true;
  try {
    await adminApiRequest(`/api/admin/talent/${encodeURIComponent(person.id)}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" }
    });
    const updatedTalent = talent.filter((entry) => entry.id !== person.id);
    talent = updatedTalent;
    try {
      saveStorage(storageKeys.talent, updatedTalent);
    } catch (error) {
      console.error("Talent profile was removed from MongoDB, but the local cache could not be updated.", error);
    }
    renderAdmin();
    showToast(`${person.name} was removed.`);
  } catch (error) {
    console.error("Unable to remove the talent profile.", error);
    showToast(error.message || "The talent profile couldn't be removed.");
    button.disabled = false;
    await refreshCatalog();
  }
});

const walletForm = document.querySelector("#wallet-form");
walletForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(walletForm).entries());
  const wallet = {
    id: `wallet-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    currency: String(values.currency).trim(),
    network: String(values.network).trim(),
    address: String(values.address).trim()
  };
  const isDuplicate = wallets.some((entry) =>
    entry.currency.toLowerCase() === wallet.currency.toLowerCase()
    && entry.network.toLowerCase() === wallet.network.toLowerCase()
    && entry.address.toLowerCase() === wallet.address.toLowerCase()
  );
  if (isDuplicate) {
    showToast("That wallet is already listed.");
    return;
  }
  const submitButton = walletForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const result = await adminApiRequest("/api/admin/wallets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet })
    });
    wallets = [result.wallet, ...wallets];
    try {
      saveStorage(storageKeys.wallets, wallets);
    } catch (error) {
      console.error("Wallet saved to MongoDB, but the local cache could not be updated.", error);
    }
    walletForm.reset();
    renderWallets();
    showToast(`${wallet.currency} wallet added.`);
  } catch (error) {
    console.error("Unable to save the crypto wallet.", error);
    showToast(error.message || "The wallet couldn't be saved.");
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#wallet-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-remove-wallet]");
  if (!button) return;
  button.disabled = true;
  try {
    await adminApiRequest(`/api/admin/wallets/${encodeURIComponent(button.dataset.removeWallet)}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" }
    });
    wallets = wallets.filter((wallet) => wallet.id !== button.dataset.removeWallet);
    try {
      saveStorage(storageKeys.wallets, wallets);
    } catch (error) {
      console.error("Wallet removed from MongoDB, but the local cache could not be updated.", error);
    }
    renderWallets();
    showToast("Wallet removed.");
  } catch (error) {
    console.error("Unable to remove the crypto wallet.", error);
    showToast(error.message || "The wallet couldn't be removed.");
    button.disabled = false;
    await refreshCatalog();
  }
});

function setAdminSignedIn(isSignedIn) {
  document.querySelector("#admin-login").hidden = isSignedIn;
  document.querySelector("#admin-workspace").hidden = !isSignedIn;
  if (isSignedIn) {
    // Reset login sections to default state
    const passwordSection = document.querySelector("#password-section");
    const otpSection = document.querySelector("#admin-otp-section");
    passwordSection.hidden = false;
    passwordSection.classList.remove("hidden");
    otpSection.hidden = true;
    otpSection.classList.remove("show");
    pendingLoginSession = null;
    loginForm.reset();
    renderAdmin();
    refreshRequests();
    refreshCatalog();
  } else {
    requests.length = 0;
    clearCachedRequests();
  }
}

const loginForm = document.querySelector("#admin-login-form");
const loginError = document.querySelector("#admin-login-error");
let pendingLoginSession = null;

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = loginForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  loginError.hidden = true;
  try {
    const response = await fetch("/api/admin/login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: new FormData(loginForm).get("password") })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Sign-in failed.");

    if (payload.otpSent) {
      // Password correct, OTP sent - show OTP form, hide password section
      pendingLoginSession = payload.sessionId;
      loginForm.reset();
      const passwordSection = document.querySelector("#password-section");
      passwordSection.hidden = true;
      const otpSection = document.querySelector("#admin-otp-section");
      otpSection.hidden = false;
      otpSection.classList.add("show");
      loginError.hidden = true;
      // Focus the OTP input
      document.querySelector("#admin-otp").focus();
    } else if (payload.authenticated) {
      // Fully authenticated
      pendingLoginSession = null;
      setAdminSignedIn(true);
    }
  } catch (error) {
    console.error("Unable to sign in to management.", error);
    loginError.textContent = error.message || "Sign-in failed. Please try again.";
    loginError.hidden = false;
  } finally {
    submitButton.disabled = false;
  }
});

const otpForm = document.querySelector("#admin-otp-form");
const otpError = document.querySelector("#admin-otp-error");
const resendOtpButton = document.querySelector("#admin-resend-otp");

// Auto-submit OTP when 6 digits entered
const otpInput = document.querySelector("#admin-otp");
otpInput.addEventListener("input", (event) => {
  const value = event.target.value.replace(/\D/g, ""); // Only digits
  if (value.length >= 6) {
    event.target.value = value.slice(0, 6);
    // Auto-submit if not already processing
    if (!otpForm.dataset.processing) {
      otpForm.dispatchEvent(new Event("submit", { cancelable: true }));
    }
  }
});

otpForm.addEventListener("submit", async (event) => {
  // Prevent double submission
  if (otpForm.dataset.processing === "true") return;
  event.preventDefault();
  otpForm.dataset.processing = "true";

  const submitButton = otpForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  otpError.hidden = true;
  resendOtpButton.disabled = true;

  try {
    const sessionId = pendingLoginSession;
    if (!sessionId) throw new Error("Session expired. Please sign in again.");

    const response = await fetch("/api/admin/verify-otp", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, otp: new FormData(otpForm).get("otp") })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Verification failed.");

    pendingLoginSession = null;
    setAdminSignedIn(true);
  } catch (error) {
    console.error("OTP verification failed.", error);
    otpError.textContent = error.message || "Invalid code. Please try again.";
    otpError.hidden = false;
  } finally {
    delete otpForm.dataset.processing;
    submitButton.disabled = false;
    resendOtpButton.disabled = false;
  }
});

resendOtpButton.addEventListener("click", async (event) => {
  event.preventDefault();
  if (!pendingLoginSession) return;

  resendOtpButton.disabled = true;
  resendOtpButton.textContent = "Sending...";

  try {
    const response = await fetch("/api/admin/resend-otp", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: pendingLoginSession })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Could not resend code.");

    otpError.textContent = "A new code has been sent to your email.";
    otpError.hidden = false;
  } catch (error) {
    console.error("Failed to resend OTP.", error);
    otpError.textContent = error.message || "Could not resend the code.";
    otpError.hidden = false;
  } finally {
    resendOtpButton.disabled = false;
    resendOtpButton.textContent = "Resend code";
  }
});

document.querySelector("#admin-logout").addEventListener("click", async () => {
  try {
    const response = await fetch("/api/admin/logout", {
      method: "POST",
      credentials: "same-origin"
    });
    if (!response.ok) throw new Error(await responseError(response));
    setAdminSignedIn(false);
  } catch (error) {
    console.error("Unable to sign out of management.", error);
    showToast("Sign out failed. Please try again.");
  }
});

async function checkAdminSession() {
  try {
    const response = await fetch("/api/admin/session", { credentials: "same-origin" });
    if (!response.ok) throw new Error(await responseError(response));
    const session = await response.json();
    // Never auto-restore from session cookie - always require password + OTP for security
    // This ensures OTP is mandatory on every login, regardless of session persistence
    setAdminSignedIn(false);
  } catch (error) {
    console.error("Unable to check management sign-in.", error);
    loginError.textContent = "Management sign-in is unavailable. Check the server and try again.";
    loginError.hidden = false;
  }
}

document.querySelector("#current-year").textContent = new Date().getFullYear();
checkAdminSession();
