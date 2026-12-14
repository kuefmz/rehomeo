import { test, expect } from "@playwright/test";
import site from "../../src/data/site.json" with { type: "json" };
import formCopy from "../../src/data/form.json" with { type: "json" };
import { endpoint } from "../../src/lib/websiteli";
import { google } from "../google";
import { photos } from "../../src/data/photos";
for (const [i, lang] of (["de", "en", "fr", "it"] as const).entries()) {
  test(lang + " private photo workflow", async ({ page }) => {
    const g = google();

    const total = [1, 3, 20, 1][i];
    let failed = false;
    let lost = false;
    await page.route(endpoint, async (route) => {
      const b = JSON.parse(route.request().postData()!);
      if (i === 1 && b.index === 1 && !failed) {
        failed = true;
        return route.abort();
      }
      if (i === 0) await page.waitForTimeout(450);
      const json = g.post(b);
      if (i === 1 && b.type === "photo-quote" && !lost) {
        lost = true;
        return route.abort();
      }
      await route.fulfill({
        json,
        headers: { "access-control-allow-origin": "*" },
      });
    });
    await page.setViewportSize({ width: i % 2 ? 1200 : 375, height: 850 });
    const route = `/${lang}/${site[lang].routes.contact}/`;
    await page.goto(route);
    await page.locator("#quote-form").evaluate((el) => {
      (el as HTMLElement).dataset.enabled = "true";
    });
    for (const [id, v] of Object.entries({
      name: "[TEST ONLY] Mock test",
      email: "test@example.invalid",
      streetAddress: "Test Street 12a",
      postcode: "8000",
      town: "Test town",
      floor: "1",
      description: "[TEST ONLY] No real delivery",
    }))
      await page.locator("#" + id).fill(v);
    for (const [id, v] of Object.entries({
      service: "clearance",
      lift: "yes",
      dismantling: "no",
    }))
      await page.locator("#" + id).selectOption(v);
    await page.locator("#privacy").check();
    await page.locator("#flexible").check();
    await expect(page.locator("legend")).toHaveText(photos[lang].label);
    const gallery = page.locator("#gallery");
    const cards = page.locator("#previews img");
    const submit = page.locator("button[type=submit]");
    if (i === 0) {
      await gallery.setInputFiles([
        {
          name: "bad.jpg",
          mimeType: "image/jpeg",
          buffer: Buffer.from("not a jpeg"),
        },
        {
          name: "document.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("%PDF"),
        },
      ]);
      await submit.click();
      await expect(page.locator("#previews [role=alert]")).toHaveCount(2);
      expect(g.rows).toHaveLength(1);
      await page.locator("#previews button").first().click();
      await page.locator("#previews button").click();
      await gallery.setInputFiles("tests/fixtures/metadata.jpg");
      await expect(cards).toHaveCount(1);
      await page.locator("#previews button").click();
      await expect(cards).toHaveCount(0);
      await gallery.setInputFiles("tests/fixtures/test.heic");
    } else {
      await page.evaluate(async (n) => {
        const canvas = document.createElement("canvas");
        canvas.width = n === 3 ? 4800 : 80;
        canvas.height = n === 3 ? 3200 : 60;
        const dt = new DataTransfer();
        for (let k = 0; k < n; k++) {
          const fmt = ["png", "jpeg", "webp"][k % 3];
          const blob = await new Promise<Blob>((resolve) =>
            canvas.toBlob((b) => resolve(b!), "image/" + fmt),
          );
          dt.items.add(new File([blob], "test." + fmt, { type: blob.type }));
        }
        document
          .querySelector("#photos")!
          .dispatchEvent(new DragEvent("drop", { dataTransfer: dt }));
      }, total);
    }
    await expect(cards).toHaveCount(total, { timeout: 20000 });
    if (total === 20) {
      await gallery.setInputFiles("tests/fixtures/test.heic");
      await expect(page.locator("#photo-warning")).toBeVisible();
      await page.locator("#photo-warning button").click();
    }
    await page.waitForTimeout(2100);
    await submit.click();
    if (i === 0) await expect(page.locator("progress")).toBeVisible();
    if (i === 1) {
      for (const count of [1, 2]) {
        await expect(page.locator("#form-status")).toContainText(
          photos[lang].failed,
        );
        expect(g.rows).toHaveLength(count);
        await expect(cards).toHaveCount(total);
        await submit.click();
      }
    }
    await expect(page.locator("#form-status")).toContainText(
      formCopy[lang].success,
      { timeout: 20000 },
    );
    expect(g.files).toHaveLength(total);
    expect(g.rows).toHaveLength(2);
    expect(g.rows[1][10]).toBe("Sent");
    expect(g.rows[1][11]).toBe("https://drive.example/private");
    expect(g.mail).toHaveLength(1);
    expect(g.mail[0].body).toContain(
      "Photos: " + total + "\nPrivate folder: " + g.rows[1][11],
    );
    await expect(cards).toHaveCount(0);
  });
}
