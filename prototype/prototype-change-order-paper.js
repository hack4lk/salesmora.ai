const changeOrderPaper = (() => {
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const sample = {
    title: "Add under-cabinet lighting",
    reason: "Customer requested additional task lighting.",
    scope: "Supply and install two LED fixtures below the existing cabinet run.",
    orderNumber: "CO-03",
    validity: "2026-12-31",
    before: 1080000,
    delta: 30000,
    lines: [{ label: "Add", detail: "LED fixture and installation · 2 × $150.00", cents: 30000 }],
  };

  function money(cents) {
    return usd.format(cents / 100);
  }

  function signed(cents) {
    return cents > 0 ? "+" + money(cents) : cents < 0 ? "−" + money(-cents) : money(0);
  }

  function read(hash = location.hash) {
    if (!hash) return sample;
    try {
      const order = JSON.parse(decodeURIComponent(hash.slice(1)));
      if (!order || !["title", "reason", "scope", "orderNumber", "validity"].every(key => typeof order[key] === "string") ||
          !Number.isSafeInteger(order.before) || !Number.isSafeInteger(order.delta) ||
          !Array.isArray(order.lines) || !order.lines.every(line => line && typeof line.label === "string" &&
            typeof line.detail === "string" && Number.isSafeInteger(line.cents))) return null;
      return order;
    } catch {
      return null;
    }
  }

  function dateLabel(value) {
    if (!value) return "";
    const date = new Date(value + "T00:00:00Z");
    return Number.isNaN(date.valueOf()) ? "" : date.toLocaleDateString("en-US", {
      month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
    });
  }

  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  function group(tag, className, ...children) {
    const node = element(tag, className);
    node.append(...children);
    return node;
  }

  function amountRow(label, amount, className) {
    return group("div", className, element("dt", "", label), element("dd", "money", amount));
  }

  function render(target, order) {
    const paper = element("article", "change-paper");
    paper.setAttribute("aria-label", "Change order document");
    const header = group("header", "paper-heading",
      group("div", "", element("strong", "", "Harbor Home Renovation"), element("p", "small muted", "(718) 555-0148")),
      group("div", "", element("p", "paper-type", "Change order " + order.orderNumber),
        element("p", "small muted", "Original estimate EST-2048 · Revision 1")));
    const details = group("dl", "fields",
      group("div", "", element("dt", "", "Prepared for"), element("dd", "", "Morgan Lee")));
    const validUntil = dateLabel(order.validity);
    if (validUntil) details.append(group("div", "", element("dt", "", "Valid until"), element("dd", "", validUntil)));
    const scope = group("section", "paper-scope", element("h3", "", "Proposed scope"),
      element("p", "", order.scope), element("h3", "", "Reason for change"), element("p", "", order.reason));
    const items = group("section", "paper-items", element("h3", "", "Line item changes"));
    if (order.lines.length) {
      const list = element("ul", "orders");
      for (const line of order.lines) {
        list.append(group("li", "paper-line",
          group("span", "paper-line-copy", element("strong", "", line.label), element("span", "", line.detail)),
          element("strong", "money", signed(line.cents))));
      }
      items.append(list);
    } else {
      items.append(element("p", "muted", "Scope change at no additional cost."));
    }

    const totals = group("dl", "amounts",
      amountRow("Original accepted total", money(1000000)),
      amountRow("Agreed total before this order", money(order.before)),
      amountRow("Proposed change", signed(order.delta)),
      amountRow("Total if accepted", money(order.before + order.delta), "total"));
    paper.append(header, details, element("h2", "paper-title", order.title), scope, items, totals);
    target.replaceChildren(paper);
  }

  function customerUrl() {
    const url = new URL("prototype-screen-61-public-change-order.html", location.href);
    url.hash = location.hash;
    return url.href;
  }

  return { read, render, customerUrl, signed, money };
})();
