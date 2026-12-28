const changeOrderDecisions = (() => {
  const storageKey = "salesmora-prototype-change-order-decisions";
  const channels = { email: "Email", phone: "Phone", "in-person": "In person", other: "Other" };

  function orderKey(order) {
    return JSON.stringify([order.orderNumber, order.title, order.reason, order.scope, order.validity, order.before, order.delta, order.lines]);
  }

  function records() {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey)) || {};
    } catch {
      return {};
    }
  }

  function read(order) {
    return order ? records()[orderKey(order)] || [] : [];
  }

  function append(order, entry, reviewedLength) {
    const all = records();
    const key = orderKey(order);
    const history = all[key] || [];
    if (history.length !== reviewedLength) return "stale";
    try {
      all[key] = [...history, entry];
      sessionStorage.setItem(storageKey, JSON.stringify(all));
      return "saved";
    } catch {
      return "unavailable";
    }
  }

  function outcomeLabel(outcome) {
    return outcome === "accepted" ? "Accepted" : "Declined";
  }

  function dateLabel(date) {
    return new Intl.DateTimeFormat("en-US", {
      month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
    }).format(new Date(date + "T00:00:00Z"));
  }

  function estimateUrl() {
    return "prototype-screen-58-estimate-change-order-entry.html?state=pending" + location.hash;
  }

  return { read, append, outcomeLabel, dateLabel, channels, estimateUrl };
})();
