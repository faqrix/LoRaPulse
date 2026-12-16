"use strict";

// Protection temporaire du prototype local. Pas de secrets ni de logs de mots de passe.
// Les tentatives sont réservées avant l'authentification asynchrone.
function createLimiter({
    now = Date.now, windowMs = 300000, accountLimit = 5,
    ipLimit = 30, maxEntries = 4096
} = {}) {
    const accounts = new Map(), ips = new Map();
    function prune(map, t) {
        for (const [k, events] of map) {
            const remaining = events.filter(e => t-e.at < windowMs);
            if (remaining.length) map.set(k, remaining);
            else map.delete(k);
        }
    }
    function accountKey(username) {
        const name = typeof username === "string" ? username.trim().toLowerCase() : "";
        return /^[a-z0-9._:-]{1,100}$/.test(name) ? name : "<invalide>";
    }
    function sourceKey(address) {
        if (typeof address !== "string" || address.length > 128 || !address)
            return "<inconnue>";
        // Uniquement l'adresse du socket : jamais les en-têtes X-Forwarded-For.
        return address.toLowerCase().replace(/^::ffff:/, "");
    }
    function reserve(address, username) {
        const t = now();
        prune(accounts, t); prune(ips, t);
        const account = accountKey(username), ip = sourceKey(address);
        const ae = accounts.get(account) || [], ie = ips.get(ip) || [];
        let wait = 0;
        if (ae.length >= accountLimit) wait = Math.max(wait, ae[0].at + windowMs - t);
        if (ie.length >= ipLimit) wait = Math.max(wait, ie[0].at + windowMs - t);
        // Capacité bornée : refuser plutôt qu'évincer des compteurs encore actifs.
        if ((!accounts.has(account) && accounts.size >= maxEntries) ||
            (!ips.has(ip) && ips.size >= maxEntries))
            wait = Math.max(wait, windowMs);
        if (wait > 0) return {allowed:false,retryAfter:Math.max(1,Math.ceil(wait/1000))};
        const event = {at:t};
        ae.push(event); ie.push(event);
        accounts.set(account,ae); ips.set(ip,ie);
        return {allowed:true,account,event};
    }
    function success(ticket) {
        if (!ticket?.allowed) return;
        // Retirer cette tentative réussie, pas les échecs ni les autres requêtes
        // simultanées. Le quota IP compte toutes les tentatives.
        const events = accounts.get(ticket.account);
        if (!events) return;
        const remaining = events.filter(e => e !== ticket.event);
        if (remaining.length) accounts.set(ticket.account,remaining);
        else accounts.delete(ticket.account);
    }
    return {reserve,success};
}

module.exports = {...createLimiter(), createLimiter};
