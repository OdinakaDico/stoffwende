const publishForm = document.querySelector("#new-listing form");

if (publishForm) {
  const fields = publishForm.elements;
  const button = publishForm.querySelector('button[type="submit"]');
  const status = publishForm.querySelector("[data-form-status]");
  status.setAttribute("role", "status");

  fields.namedItem("step").value = "1";
  fields.namedItem("step").readOnly = true;
  publishForm.querySelector(".listing-editor-intro").textContent =
    "Delivery fees apply once per supplier per order. For different fees, the highest applies.";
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
      region: data.get("region"),
      description: data.get("description").trim(),
      delivery_fee_cents: delivery ? Math.round(Number(data.get("shipping")) * 100) : 0,
      pickup: fields.namedItem("pickup").checked,
      delivery_from_metres: delivery ? Number(data.get("delivery_minimum")) : null,
    };

    submitting = true;
    button.disabled = true;
    status.textContent = "Publishing fabric…";

    try {
      const photo = fields.namedItem("photo").files[0];
      if (photo) {
        if (photo.size > 3 * 1024 * 1024) {
          status.textContent = "Choose a photo under 3 MB.";
          return;
        }
        fabric.photo = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.onerror = reject;
          reader.readAsDataURL(photo);
        });
      }
      const response = await fetch("/api/fabrics", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fabric),
      });

      if (response.status === 201) {
        sessionStorage.setItem("shopNotice", "Fabric published. Your listing is available on the marketplace.");
        window.location.assign("supplier-marketplace.html");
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
    } finally {
      submitting = false;
      button.disabled = false;
    }
  });
}
