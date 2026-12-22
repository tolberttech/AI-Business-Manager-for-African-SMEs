import { expect, test } from "@playwright/test";
import { demo, signUp } from "./helpers";
/** Opens every page of a full demo workspace, on a computer and a phone, following links to detail pages. */
for (const [name, viewport, scheme] of [["computer", { width: 1280, height: 900 }, "light"], ["phone", { width: 375, height: 740 }, "dark"]] as const)
  test(`every page works on a ${name}`, async ({ browser }) => {
    test.setTimeout(170_000);
    const ctx = await browser.newContext({ viewport, colorScheme: scheme });
    const page = await ctx.newPage();
    const problems: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") problems.push(`${page.url()}: ${m.text()}`); });
    page.on("pageerror", (e) => problems.push(`${page.url()}: ${e}`));
    await signUp(page);
    const slug = await demo(page), b = `/b/${slug}`;
    const seen = new Set<string>(), queue = [b, "/account", "/onboarding"];
    const kinds = new Map<string, number>();
    while (queue.length) {
      const path = queue.shift()!;
      if (seen.has(path)) continue;
      // Two examples of each kind of detail page are enough.
      const kind = path.replace(/\/c[a-z0-9]{20,}/g, "/:id").replace(/([?&](?:from|to)=)[^&]+/g, "$1x");
      if ((kinds.get(kind) ?? 0) >= 2) continue;
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1); seen.add(path);
      const res = await page.goto(path);
      if (res!.status() !== 200) problems.push(`${path}: HTTP ${res!.status()}`);
      if (!(await page.locator("h1, textarea").count())) problems.push(`${path}: no heading`);
      if (/couldn.t be loaded|Something went wrong|couldn.t find that/.test(await page.locator('body').innerText())) problems.push(`${path}: error screen`);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 0) problems.push(`${path}: ${over}px too wide`);
      const nameless = await page.evaluate(() => [...document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea")].filter((e) => !(e.textContent?.trim() || e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") || (e as HTMLInputElement).labels?.length)).map((e) => e.outerHTML.slice(0, 120)));
      nameless.forEach((h) => problems.push(`${path}: control without a name ${h}`));
      for (const h of await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")!)))
        if (h.startsWith(b)) { if (/\/(pdf|export|files)\//.test(h)) { const k = h.replace(/\/c[a-z0-9]{20,}/g, "/:id").replace(/[?&](period|from|to)=[^&]+/g, ""); if (!kinds.has(k)) { kinds.set(k, 1); const r = await page.request.get(h); if (r.status() !== 200 || (await r.body()).length < 500) problems.push(`${h}: HTTP ${r.status()}`); } } else queue.push(h); }
    }
    console.log(`${name}: ${seen.size} pages, ${kinds.size} kinds`);
    expect(problems).toEqual([]);
    expect(seen.size).toBeGreaterThan(45);
    await ctx.close();
  });
