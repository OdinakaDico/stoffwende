const publishForm = document.querySelector("#new-listing form");

if (publishForm) {
  const fields = publishForm.elements;
  const button = publishForm.querySelector('button[type="submit"]');
  const status = publishForm.querySelector("[data-form-status]");
  status.setAttribute("role", "status");

  // The current API takes the city from the signed-in supplier's profile.
  // Region, description, and photos are not yet stored for new listings.
  for (const name of ["region", "description", "photo"]) {
    fields.namedItem(name).disabled = true;
  }

  // These are the current marketplace demo terms.
  fields.namedItem("step").value = "1";
  fields.namedItem("step").readOnly = true;
  fields.namedItem("shipping").value = "0";
  fields.namedItem("shipping").readOnly = true;

  publishForm.querySelector(".listing-editor-intro").textContent =
    "Your listing uses your business city. Orders use 1 m increments. " +
    "Delivery, if offered, is free in this demo. Region, description and photo are unavailable.";

  let submitting = false;

  publishForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    event.stopPropagation(); // Skip the existing preview-only submit handler.
    if (submitting) return;

    const data = new FormData(publishForm);
    const delivery = fields.namedItem("delivery").checked;
    const fabric = {
      name: data.get("name").trim(),
      fabric_type: data.get("type"),
      colour: data.get("colour").trim(),
      composition: data.get("composition").trim(),
      price_cents_per_metre: Math.round(Number(data.get("price")) * 100),
      available_metres: Number(data.get("stock")),
      minimum_order_metres: Number(data.get("minimum")),
      width_cm: Number(data.get("width")),
      pickup: fields.namedItem("pickup").checked,
      delivery_from_metres: delivery ? Number(data.get("delivery_minimum")) : null,
    };

    submitting = true;
    button.disabled = true;
    status.textContent = "Publishing fabric…";

    try {
      const response = await fetch("/api/fabrics", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fabric),
      });

      if (response.status === 201) {
        window.location.assign("buyer_marketplace.html?view=guest");
        return;
      }

      if (response.status === 401) {
        status.textContent =
          "Please sign in as a supplier, then return to this form and publish again.";
      } else {
        const result = await response.json();
        status.textContent = Array.isArray(result.detail)
          ? result.detail.map((error) => error.msg).join(" ")
          : result.detail || `Publishing failed (${response.status}).`;
      }
    } catch {
      status.textContent =
        "Could not confirm publication. Check the marketplace before trying again.";
    }

    submitting = false;
    button.disabled = false;
  });
}