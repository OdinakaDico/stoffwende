const publishForm = document.querySelector("#new-listing form");

if (publishForm) {
  const fields = publishForm.elements;
  const status = publishForm.querySelector("[data-form-status]");
  status.setAttribute("role", "status");

  fields.namedItem("step").value = "1";
  fields.namedItem("step").readOnly = true;
  publishForm.querySelector(".listing-editor-intro").textContent =
    "Delivery fees apply once per supplier per order. For different fees, the highest applies.";
  document.body.addEventListener("submit", async (event) => {
    const form = event.target;
    const editing = form.hasAttribute("data-listing-id");
    const changingStatus = form.matches("[data-listing-status-form]");
    if (form !== publishForm && !editing && !changingStatus) return;
    event.preventDefault();
    event.stopPropagation();
    const button = form.querySelector('button[type="submit"]');
    if (button.disabled) return;
    let status = form.querySelector("[data-form-status]");
    if (!status) {
      status = document.createElement("p");
      status.dataset.formStatus = "";
      status.setAttribute("role", "status");
      form.append(status);
    }
    const fields = form.elements;
    button.disabled = true;
    const id = form.dataset.listingId || fields.namedItem("fabric_id")?.value;
    const url = id ? "/api/suppliers/fabrics/" + encodeURIComponent(id) : "/api/fabrics";
    const method = changingStatus ? "PATCH" : editing ? "PUT" : "POST";
    status.textContent = id ? "Saving changes…" : "Publishing fabric…";
    try {
      let payload;
      if (changingStatus) {
        payload = {status: fields.namedItem("status").value};
      } else {
        const data = new FormData(form);
        const delivery = fields.namedItem("delivery").checked;
        payload = {
          name: data.get("name").trim(),
          fabric_type: data.get("type"),
          colour: data.get("colour").trim(),
          composition: data.get("composition").trim(),
          price_cents_per_metre: Math.round(Number(data.get("price")) * 100),
          available_metres: Number(data.get("stock")),
          minimum_order_metres: Number(data.get("minimum")),
          width_cm: Number(data.get("width")),
          region: data.get("region"),
          description: data.get("description").trim(),
          delivery_fee_cents: delivery ? Math.round(Number(data.get("shipping")) * 100) : 0,
          pickup: fields.namedItem("pickup").checked,
          delivery_from_metres: delivery ? Number(data.get("delivery_minimum")) : null,
        };
        const photo = fields.namedItem("photo").files[0];
        if (photo) {
          if (photo.size > 3 * 1024 * 1024) {
            status.textContent = "Choose a photo under 3 MB.";
            return;
          }
          payload.photo = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(",")[1]);
            reader.onerror = reject;
            reader.readAsDataURL(photo);
          });
        }
      }
      if (id) payload.revision = Number(form.dataset.revision);
      const response = await fetch(changingStatus ? url + "/status" : url, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (response.status === 204) {
        sessionStorage.setItem("shopNotice", changingStatus ?
          (payload.status === "paused" ? "Listing paused." : "Listing is back on the marketplace.") : "Listing updated.");
        window.location.reload();
        return;
      }

      if (response.status === 201) {
        sessionStorage.setItem("shopNotice", "Fabric published. Your listing is available on the marketplace.");
        window.location.assign("supplier-marketplace.html");
        return;
      }

      if (response.status === 401) {
        status.textContent =
          "Please sign in as a supplier, then return to your workspace.";
      } else {
        const result = await response.json();
        status.textContent = Array.isArray(result.detail)
          ? result.detail.map((error) => error.msg).join(" ")
          : result.detail || `Publishing failed (${response.status}).`;
      }
    } catch {
      status.textContent =
        "Could not confirm the change. Check your workspace before trying again.";
    } finally {
      button.disabled = false;
    }
  });
}
