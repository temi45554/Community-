const tableWrap = document.getElementById("table-wrap");
const searchInput = document.getElementById("search");
const API_BASE = "https://community-jath.onrender.com";
let submissionsCache = [];

function getSubmissions() {
  return submissionsCache;
}

async function loadSubmissions() {
  try {
    const response = await fetch(API_BASE + "/api/submissions");
    if (!response.ok) throw new Error("Could not load submissions.");
    const rows = await response.json();
    submissionsCache = rows.map((item) => ({
      id: item.id,
      createdAt: item.created_at,
      status: item.status || "pending",
      motherName: item.mother_name,
      age: item.age,
      sex: item.sex,
      maritalStatus: item.marital_status,
      phone: item.phone,
      email: item.email,
      monthlyIncome: item.monthly_income,
      driverLicense: item.driver_license,
      payment: item.payment,
      housing: item.housing,
      pictureData: item.picture_url,
      pictureName: item.picture_name
    }));
  } catch (error) {
    showToast(error.message);
  }
}

function showToast(message) {
  const existingToast = document.querySelector(".toast");
  if (existingToast) existingToast.remove();

  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.textContent = message;
  document.body.appendChild(toast);

  window.setTimeout(() => toast.remove(), 5000);
}

function getFilteredSubmissions(filter = "all") {
  const query = searchInput ? searchInput.value.trim().toLowerCase() : "";
  return getSubmissions().filter((item) => {
    const matchesFilter = filter === "all" || (item.status || "pending") === filter;
    const matchesSearch = Object.values(item).join(" ").toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });
}

function updateStats() {
  const submissions = getSubmissions();
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };
  setText("total-count", submissions.length);
  setText("pending-count", submissions.filter((item) => (item.status || "pending") === "pending").length);
  setText("accepted-count", submissions.filter((item) => item.status === "accepted").length);
  setText("rejected-count", submissions.filter((item) => item.status === "rejected").length);
}

function renderTable(filter = "all") {
  if (!tableWrap) return;
  const filtered = getFilteredSubmissions(filter);
  updateStats();

  if (!filtered.length) {
    tableWrap.innerHTML = '<div class="empty">No submissions found.</div>';
    return;
  }

  tableWrap.innerHTML = `
    <table>
      <thead><tr>
        <th>Picture</th><th>Mother Name</th><th>Age</th><th>Sex</th><th>Marital Status</th>
        <th>Phone</th><th>Email</th><th>Income</th><th>Licence</th><th>Payment</th>
        <th>Housing</th><th>Submitted</th><th>Status</th><th>Action</th>
      </tr></thead>
      <tbody>${filtered.map((item) => `
        <tr>
          <td>${item.pictureData ? `<img src="${item.pictureData}" alt="${item.pictureName || "Submission picture"}">` : "-"}</td>
          <td>${item.motherName || "-"}</td><td>${item.age || "-"}</td><td>${item.sex || "-"}</td>
          <td>${item.maritalStatus || "-"}</td><td>${item.phone || "-"}</td><td>${item.email || "-"}</td>
          <td>${item.monthlyIncome || "-"}</td><td>${item.driverLicense || "-"}</td>
          <td>${item.payment || "-"}</td><td>${item.housing || "-"}</td>
          <td>${new Date(item.createdAt).toLocaleString()}</td>
          <td><span class="status-badge ${item.status || "pending"}">${item.status || "pending"}</span></td>
          <td><div class="action-cell">
            <button class="action-button accept" type="button" data-action="accepted" data-id="${item.id}">Accept</button>
            <button class="action-button reject" type="button" data-action="rejected" data-id="${item.id}">Reject</button>
          </div></td>
        </tr>`).join("")}</tbody>
    </table>`;
}

function renderPictures() {
  const grid = document.getElementById("picture-grid");
  if (!grid) return;
  const pictures = getSubmissions().filter((item) => item.pictureData);
  grid.innerHTML = pictures.length
    ? pictures.map((item) => `
        <article class="picture-card">
          <img src="${item.pictureData}" alt="${item.pictureName || "Submitted picture"}">
          <p>${item.motherName || "Unnamed submission"}<br><span class="status-badge ${item.status || "pending"}">${item.status || "pending"}</span></p>
        </article>`).join("")
    : '<div class="empty">No pictures submitted.</div>';
}

if (tableWrap) {
  tableWrap.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const submissions = getSubmissions();
    const selected = submissions.find((item) => String(item.id) === button.dataset.id);
    if (!selected) return;
    try {
      const response = await fetch(`${API_BASE}/api/submissions/${button.dataset.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: button.dataset.action })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Status update failed.");
      if (button.dataset.action === "accepted") {
        showToast(result.emailSent
          ? `Submission accepted. Email sent successfully${result.emailMessageId ? ` (ID: ${result.emailMessageId})` : "."}`
          : "Submission accepted, but no email address was available.");
      } else {
        showToast("Submission rejected.");
      }
      await renderCurrentPage();
    } catch (error) {
      showToast(error.message);
    }
  });
}

if (searchInput) searchInput.addEventListener("input", renderCurrentPage);

const clearButton = document.getElementById("clear-submissions");
if (clearButton) {
  clearButton.addEventListener("click", async () => {
    if (confirm("Clear all submissions?")) {
      await fetch(API_BASE + "/api/submissions", { method: "DELETE" });
      await renderCurrentPage();
    }
  });
}

window.addEventListener("storage", renderCurrentPage);

async function renderCurrentPage() {
  await loadSubmissions();
  const page = document.body.dataset.adminPage || "dashboard";
  if (page === "pictures") renderPictures();
  else if (page === "pending") renderTable("pending");
  else if (page === "accepted") renderTable("accepted");
  else if (page === "rejected") renderTable("rejected");
  else renderTable("all");
  updateStats();
}

renderCurrentPage();
