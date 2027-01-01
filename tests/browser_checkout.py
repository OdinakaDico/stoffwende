"""Test a running development stack using two roles in one Chromium profile."""

import os
from io import BytesIO
from uuid import uuid4

from PIL import Image
from playwright.sync_api import expect, sync_playwright


def fill_fields(form, values):
    for name, value in values.items():
        form.locator(f'[name="{name}"]').fill(value)


def test_marketplace(browser):
    run_id = uuid4().hex[:12]
    name = f"Akwete weave {run_id}"
    context = browser.new_context(
        base_url=os.getenv("STOFFWENDE_TEST_URL", "http://localhost:8000"),
        ignore_https_errors=True,
    )
    supplier = context.new_page()
    buyer = context.new_page()
    errors = []
    for page in (supplier, buyer):
        page.on("pageerror", lambda error: errors.append(str(error)))
    supplier.goto("/shop/")
    supplier.locator("#supplier-signup-button").click()
    form = supplier.locator("#supplier-signup-form")
    fill_fields(
        form,
        {
            "company": "Weavers",
            "city": "Passau",
            "email": f"weaver-{run_id}@example.com",
            "password": "Supplier1234!",
        },
    )
    form.locator("[type=submit]").click()
    supplier.wait_for_url("**/supplier-workspace.html")
    expect(supplier.locator("[data-shop-notice]")).to_contain_text("Account created")
    supplier.locator('[data-open-dialog="new-listing"]').first.click()
    form = supplier.locator("#new-listing form")
    fill_fields(
        form,
        {
            "name": name,
            "colour": "Blue",
            "composition": "Cotton",
            "price": "5",
            "minimum": "1",
            "stock": "12",
            "width": "140",
            "description": "Handwoven cotton",
        },
    )
    form.locator("[name=type]").select_option(label="Cotton")
    form.locator("[name=region]").select_option(label="Bavaria")
    form.locator("[name=delivery]").check()
    fill_fields(form, {"delivery_minimum": "1", "shipping": "4.25"})
    image = BytesIO()
    Image.new("RGB", (4, 3), "blue").save(image, format="PNG")
    form.locator("[name=photo]").set_input_files(
        {"name": "weave.png", "mimeType": "image/png", "buffer": image.getvalue()}
    )
    form.locator("[type=submit]").click()
    supplier.wait_for_url("**/supplier-marketplace.html")
    expect(supplier.locator("[data-shop-notice]")).to_contain_text("Fabric published")
    expect(supplier.locator(".product-card").filter(has_text=name)).to_have_count(1)
    supplier.goto("/shop/supplier-workspace.html")
    supplier.reload()
    expect(supplier.locator(".workspace-card")).to_contain_text(name)
    expect(supplier.locator(".workspace-card img")).to_have_count(1)

    supplier.locator(".workspace-card").click()
    supplier.get_by_role("button", name="Edit fabric").click()
    editor = supplier.locator("dialog[open] form[data-listing-id]")
    name += " edited"
    editor.locator("[name=name]").fill(name)
    editor.get_by_role("button", name="Save changes").click()
    expect(supplier.locator(".workspace-card")).to_contain_text(name)
    expect(supplier.locator(".workspace-card img")).to_have_count(1)
    supplier.locator(".workspace-card").click()
    supplier.get_by_role("button", name="Pause listing").click()
    expect(supplier.locator(".workspace-card")).to_contain_text("Paused")
    buyer.goto("/shop/buyer_marketplace.html")
    expect(buyer.locator(".product-card").first).to_be_visible()
    expect(buyer.locator(".product-card").filter(has_text=name)).to_have_count(0)
    supplier.locator(".workspace-card").click()
    supplier.get_by_role("button", name="Resume listing").click()
    expect(supplier.locator(".workspace-card")).to_contain_text("Published")

    buyer.goto("/shop/buyer_marketplace.html")
    card = buyer.locator(".product-card").filter(has_text=name)
    card.get_by_role("button", name="View fabric", exact=True).click()
    detail = buyer.locator("dialog[open]")
    expect(detail).to_contain_text("Handwoven cotton")
    detail.locator("input[value=delivery]").check()
    detail.get_by_role("button", name="Add to bag").click()
    expect(buyer.locator("header .bag-button .count").first).to_have_text("1")
    buyer.goto("/shop/buyer_bag.html")
    expect(buyer.locator('[data-bag-amount="shipping"]')).to_have_text("€4.25")
    buyer.locator("[data-finalise-order]").click()
    buyer.locator("[data-order-feedback]").get_by_role(
        "button", name="Create buyer account"
    ).click()
    form = buyer.locator("#buyer-signup-form")
    fill_fields(
        form,
        {
            "email": f"buyer-{run_id}@example.com",
            "password": "Buyer123456!",
            "confirmation": "Buyer123456!",
        },
    )
    form.locator("[type=submit]").click()
    expect(buyer.locator("[data-shop-notice]")).to_contain_text("Account created")
    expect(buyer.locator('[data-bag-amount="total"]')).to_have_text("€9.25")
    buyer.locator("[data-finalise-order]").click()
    expect(buyer.locator("[data-order-feedback]")).to_contain_text("Demo order SW-")
    supplier.goto("/shop/supplier-orders.html")
    expect(supplier.locator("main")).to_contain_text(name)
    supplier.get_by_role("button", name="View and update order").click()
    supplier.locator("[data-update-fulfilment]").click()
    expect(supplier.locator("[data-orders-status]")).to_have_text("Fulfilment updated.")
    buyer.goto("/shop/buyer_orders.html")
    expect(buyer.locator("main")).to_contain_text("Dispatched")
    buyer.goto("/shop/buyer_marketplace.html")
    card = buyer.locator(".product-card").filter(has_text=name)
    card.get_by_role("button", name=f"Save {name}", exact=True).click()
    expect(card.locator("[data-bookmark]")).to_have_attribute("aria-pressed", "true")
    buyer.goto("/shop/buyer_bookmarks.html")
    buyer.reload()
    saved_card = buyer.locator(".product-card").filter(has_text=name)
    expect(saved_card).to_be_visible()
    saved_card.get_by_role("button", name="View fabric", exact=True).click()
    expect(buyer.locator("dialog[open]")).to_contain_text("Handwoven cotton")
    expect(buyer.locator("dialog[open] [data-detail-image] img")).to_have_attribute(
        "src", saved_card.locator(".product-visual img").get_attribute("src")
    )
    supplier.goto("/shop/supplier-account.html")
    business = supplier.locator('[data-settings-editor="business"]')
    expect(business.locator('[name="company"]')).to_have_value("Weavers")
    supplier.locator("summary").filter(has_text="Business information").click()
    business.locator("[data-settings-edit]").click()
    fill_fields(business, {"company": "Akwete Studio", "bio": "Woven in small batches.",
                           "inquiry_email": "contact@example.com"})
    business.locator("[type=submit]").click()
    expect(business.locator("[data-settings-status]")).to_have_text("Changes saved.")
    picture = supplier.locator('[data-settings-editor="picture"]')
    supplier.locator("summary").filter(has_text="Profile picture").click()
    picture.locator("[data-settings-edit]").click()
    picture.locator('input[type="file"]').set_input_files({
        "name": "studio.png", "mimeType": "image/png", "buffer": image.getvalue()
    })
    picture.locator("[type=submit]").click()
    expect(picture.locator("[data-settings-status]")).to_have_text("Changes saved.")
    supplier.reload()
    expect(business.locator('[name="company"]')).to_have_value("Akwete Studio")
    buyer.goto("/shop/buyer_marketplace.html")
    buyer.locator(".product-card").filter(has_text=name).get_by_role("link", name="Akwete Studio").click()
    expect(buyer.locator("[data-business-name]")).to_have_text("Akwete Studio")
    expect(buyer.locator("[data-business-bio]")).to_have_text("Woven in small batches.")
    expect(buyer.locator("[data-business-contact]")).to_contain_text("contact@example.com")
    expect(buyer.locator("[data-business-avatar] img")).to_have_count(1)
    expect(buyer.locator(".product-card")).to_have_count(1)
    expect(buyer.locator(".product-card")).to_contain_text(name)
    assert not errors, errors
    context.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.getenv("STOFFWENDE_CHROMIUM"), args=["--no-sandbox"]
        )
        test_marketplace(browser)
        browser.close()
        print("Supplier publication, guest checkout and order fulfilment passed.")
