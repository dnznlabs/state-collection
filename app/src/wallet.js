/* The wallet: which one is in use, the account it has handed over, and the chain it is on. Discovery,
   the remembered pick, connect, disconnect, what a chain change does, and what a phone with no wallet
   is offered all live here, so a project takes the standard behaviour by taking this file.

   It writes no DOM and reads none of the page's globals. The store and the page's two redraws arrive
   through `init`; the page reads the state back through the getters and draws the wallet menu from
   `menuRows`, which is data, not markup. `Model` is the one sibling it uses, for the store keys and
   the choice between wallets, so it is inlined after model.js. Imported by test/wallet.test.mjs,
   which fails on a function here that it does not name. */
const Wallet = (() => {
  /* `P` is the wallet and only the wallet. `CHAIN` is a number, or null before anything has been
     read, and `asChain` is the only place that decides so: `eth_chainId` answers a hex string,
     anything unreadable becomes null rather than NaN, so `CHAIN === null` stays the single "not read
     yet". */
  let P = null, ACC = null, CHAIN = null, WALLET = false, WALLETS = [], PICK = '';
  const K_WALLET = Model.storeKey('wallet'), K_OFF = Model.storeKey('off');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /* The page's: its store helper, and the two redraws a change of account calls for — the header
     first, then whatever the page gates on it. */
  let store = null, onAccount = () => {}, onChain = () => {};

  /** Hands over the page's store and its two redraws. Called once, before `discover`. */
  function init(o) {
    store = o.store;
    if (o.onAccount) onAccount = o.onAccount;
    if (o.onChain) onChain = o.onChain;
  }
  function asChain(id) { if (id == null) return null; const n = Number(id); return Number.isFinite(n) ? n : null; }

  /* ---- state ------------------------------------------------------------------------------- */
  /** The account the wallet handed over, or null. */
  function acc() { return ACC; }
  /** The wallet's chain as a number, or null before it has been read. */
  function chain() { return CHAIN; }
  /** Whether a wallet is in use — one to connect through, whether or not it has handed over an
      account yet. */
  function connected() { return WALLET && !!P; }
  /** Every wallet that announced, in the order they did. A copy: the list is this file's. */
  function wallets() { return WALLETS.slice(); }
  /** The wallet itself, for the one place a page may read through it: a chain the page has no
      endpoint for. Every ask of it is made here, by name. */
  function provider() { return P; }

  /* ---- discovery --------------------------------------------------------------------------- */
  /* Every announcement, not the first: a visitor with two extensions used to get whichever announced
     first, with no way to reach the other. The listener is never removed, so an extension that
     announces late joins the list and is offered on the next Connect. `info.rdns` is the identity a
     remembered choice is stored under; `info.name` is the wallet's own string and is only ever
     handed on as text, by `menuRows`. `window.ethereum` is read only when nothing announced at all:
     an extension that announces is reachable by its own rdns, and the global is whichever one won
     the race for it. */
  async function discover() {
    addEventListener('eip6963:announceProvider', e => {
      const d = e && e.detail;
      if (!d || !d.provider || !d.info || !d.info.rdns) return;
      if (!WALLETS.some(w => w.info.rdns === d.info.rdns)) WALLETS.push(d);
    });
    dispatchEvent(new Event('eip6963:requestProvider'));
    await sleep(150);
    const remembered = store.get(K_WALLET) || '';
    /* Forgotten only when wallets announced and the remembered one was not among them. A load where
       nothing announces is a disabled or slow extension, not a choice withdrawn. */
    if (WALLETS.length && remembered && !WALLETS.some(w => w.info.rdns === remembered)) store.set(K_WALLET, '');
    const chosen = Model.pickWallet(WALLETS, remembered);
    PICK = chosen ? chosen.info.rdns : '';
    P = (chosen && chosen.provider) || (WALLETS.length === 0 ? window.ethereum : null) || null;
    WALLET = !!P;
    if (!P) return;
    wire();
    /* Only a wallet has an account to report, and only while the visitor has not asked to be left
       alone: a wallet without `wallet_revokePermissions` hands the account back on the next load, so
       the page remembers the request and stops asking. */
    if (!store.get(K_OFF)) { try { const a = await P.request({ method: 'eth_accounts' }); ACC = a[0] || null; } catch (e) {} }
    try { CHAIN = asChain(await P.request({ method: 'eth_chainId' })); } catch (e) {}
  }
  /*DEV*/
  /* In place of `discover`, for a dev build given an endpoint: anvil's accounts are unlocked, so the
     endpoint is a wallet as much as it is a transport, and the write path can be driven with no
     extension in the browser. */
  async function adopt(p, from) {
    P = p; ACC = from; WALLET = true;
    try { CHAIN = asChain(await P.request({ method: 'eth_chainId' })); } catch (e) {}
  }
  /*DEV*/
  /* The provider's two events, wired in one place because a pick wires the same pair.

     Each handler belongs to the provider it was attached to and does nothing unless that provider is
     still the one in use. EIP-1193's `removeListener` is optional and some wallets do not implement
     it, so the guard is the provider's own identity, captured here and compared when the event
     arrives: without it, picking wallet A and then wallet B leaves A able to set `ACC` while sends go
     through B — one wallet's address on screen, another's signature on the chain. `WIRED` makes it at
     most once per provider, because picking the same wallet twice would otherwise act on every event
     twice. */
  const WIRED = new WeakSet();
  function wire() {
    const p = P;
    if (!p || !p.on || WIRED.has(p)) return;
    WIRED.add(p);
    p.on('accountsChanged', a => { if (p !== P || store.get(K_OFF)) return; ACC = a[0] || null; onAccount(); onChain(); });
    p.on('chainChanged', id => { if (p !== P) return; chainChanged(id); });
  }
  /* Reload only when the chain actually changed. Phantom's in-app browser emits `chainChanged` on
     load with the chain the page is already reading, and reloading on every event is a page that
     reloads for ever. Before anything has been read there is nothing to re-read, so the first event
     only records it. Nothing the page has painted depends on the wallet's chain — every read is the
     page's own — so this is about what a send would do, which the page's write helper re-reads at
     send time anyway, through `readChain`. */
  function chainChanged(id) {
    const n = asChain(id);
    if (n === null || CHAIN === null || n === CHAIN) { if (n !== null) CHAIN = n; return; }
    location.reload();
  }

  /* ---- connect · disconnect ---------------------------------------------------------------- */
  /* `wallet_requestPermissions` first: it is what makes a wallet that supports it prompt again after a
     disconnect, where `eth_requestAccounts` would hand the account back silently. A wallet without it
     answers with an error rather than a prompt, so the older method is the fallback — but not after a
     refusal (4001), which would prompt a second time for an answer already given. */
  async function connect() {
    store.set(K_OFF, '');
    let a = [];
    try {
      await P.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] });
      a = await P.request({ method: 'eth_accounts' });
    } catch (e) {
      if (e && e.code === 4001) { onAccount(); return; }
      a = await P.request({ method: 'eth_requestAccounts' });
    }
    ACC = a[0] || null;
    try { CHAIN = asChain(await P.request({ method: 'eth_chainId' })); } catch (e) {}
    onAccount(); onChain();
  }
  /* A pick is remembered only once the wallet has handed back an account. The wallet has to be in use
     before it can be asked, so the choice is made in memory first and written to the store last: a
     visitor who picks a wallet and then abandons its prompt is left where they started, reading
     through the page's own endpoint with the menu offered again. `finally`, not a plain sequence, so
     a wallet whose request throws does not leave the pick behind either. */
  async function usePick(rdns) {
    const w = WALLETS.find(x => x.info.rdns === rdns);
    if (!w) return;
    const was = { PICK, P, WALLET, CHAIN };
    PICK = rdns; P = w.provider; WALLET = true;
    wire();
    try {
      await connect();
    } finally {
      if (ACC) store.set(K_WALLET, rdns);
      else { PICK = was.PICK; P = was.P; WALLET = was.WALLET; CHAIN = was.CHAIN; onAccount(); onChain(); }
    }
  }
  /* Revoking (EIP-2255) is what survives a reload; the mark is set before the revoke, not after,
     because the mark is what holds across one and a revoke that throws must not leave the page
     connected to a wallet the visitor has dismissed. The choice is forgotten too where there was one
     to make, so the next Connect offers the menu again rather than reconnecting what was just
     dismissed. */
  async function disconnect() {
    store.set(K_OFF, '1');
    try { await P.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }); } catch (e) {}
    if (WALLETS.length > 1) { PICK = ''; store.set(K_WALLET, ''); WALLET = false; P = null; }
    ACC = null; onAccount(); onChain();
  }

  /* ---- sending ------------------------------------------------------------------------------ */
  /** The wallet's chain, read now and never trusted from what was read before: a provider with no
      event emitter never fires `chainChanged`, so a mid-session switch is only seen by asking. What
      it answers becomes `chain()`, unreadable included, so a failed read is null and not stale. */
  async function readChain() {
    let on = null;
    try { on = asChain(await P.request({ method: 'eth_chainId' })); } catch (e) {}
    CHAIN = on;
    return on;
  }
  /** One transaction, for the wallet to sign and send: the hash, or the wallet's own error. Its
      `from` is checked against the accounts the wallet has connected to this page *now*, as the chain
      is by `readChain`: MetaMask's in-app browser can change or drop the site's account without an
      `accountsChanged`, and then refuses the send as "must provide an ethereum address". An account
      that is not connected is asked for; a different one is adopted and the send refused, because the
      hand on screen was drawn from the old one and a mint from another wallet is another ward. */
  async function send(params) {
    const has = a => Array.isArray(a) && a.some(x => String(x).toLowerCase() === String(params.from).toLowerCase());
    let a = null;
    try { a = await P.request({ method: 'eth_accounts' }); } catch (e) {}
    if (!has(a)) {
      a = await P.request({ method: 'eth_requestAccounts' });
      if (!has(a)) {
        ACC = (Array.isArray(a) && a[0]) || null; onAccount(); onChain();
        throw new Error('the wallet is on another account now — check what it shows and press again');
      }
    }
    return P.request({ method: 'eth_sendTransaction', params: [params] });
  }

  /* ---- the network -------------------------------------------------------------------------- */
  /* Asked only when the visitor presses for it, never on load or connect: the prompt is the
     wallet's, so the page offers it behind a button. Wallets keep a network per site, and a phone
     has no picker of its own, so without this a wallet on another chain cannot reach this one from
     the page at all. A switch that takes lands in `chainChanged`, which reloads; nothing more is
     done here. What comes back is a word the page can branch on, so a declined prompt (4001) is
     told from a failure without reading an error string. */
  /** Asks the wallet to move to chain `id` (a number or decimal string): 'switched', 'declined',
      'unknown' when the wallet has no such chain (4902), or 'refused'. */
  async function switchChain(id) {
    try {
      await P.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x' + Number(id).toString(16) }] });
      return 'switched';
    } catch (e) {
      const code = e && e.code;
      return code === 4001 ? 'declined' : code === 4902 ? 'unknown' : 'refused';
    }
  }

  /* ---- the menu ----------------------------------------------------------------------------- */
  /* "Phone or tablet", in the order the hints become reliable: the browser's own `mobile` boolean
     where it exists, then the user-agent's own words, then an iPad — which reports a Mac user-agent
     and is told apart only by having more than one touch point. */
  function isPhone() {
    const n = navigator, u = n.userAgent || '';
    if (n.userAgentData && typeof n.userAgentData.mobile === 'boolean') return n.userAgentData.mobile;
    if (/Android|iPhone|iPad|iPod/.test(u)) return true;
    return /Macintosh/.test(u) && n.maxTouchPoints > 1;
  }
  /* What a phone with no wallet is offered: each link opens this page — this host, this path, this
     fragment — in the wallet's own browser, where a wallet exists to connect. Only over https:,
     because a link built from an http: or file: page hands the wallet somewhere it should not go, and
     only while no wallet has been found: a visitor who has one does not need an app store. */
  function phoneLinks() {
    if (WALLET || WALLETS.length || location.protocol !== 'https:' || !isPhone()) return [];
    const here = location.host + location.pathname + location.hash;
    const url = encodeURIComponent(location.protocol + '//' + here);
    return [['MetaMask', 'https://metamask.app.link/dapp/' + here], ['Coinbase Wallet', 'https://go.cb-w.com/dapp?cb_url=' + url]];
  }
  /** The wallet menu's rows, in order, as data: `{ kind, text }`, with `rdns` on a `pick` and `href`
      on a `link`. Disconnect while there is an account; otherwise one pick per wallet that
      announced; otherwise why there is nothing to connect to, and a phone's links. `text` is a
      wallet's own string where it names one, so it is text and only ever text. */
  function menuRows() {
    if (ACC) return [{ kind: 'disconnect', text: 'disconnect' }];
    if (WALLETS.length) return WALLETS.map(w => ({ kind: 'pick', text: w.info.name || w.info.rdns, rdns: w.info.rdns }));
    return [{ kind: 'note', text: 'no wallet found — open this page in a browser with a wallet to send transactions.' }]
      .concat(phoneLinks().map(([name, href]) => ({ kind: 'link', text: 'open in ' + name, href })));
  }

  return {
    init, asChain, acc, chain, connected, wallets, provider, discover,
    /*DEV*/ adopt, /*DEV*/
    wire, chainChanged, connect, usePick, disconnect, readChain, send, switchChain, isPhone, phoneLinks, menuRows,
  };
})();
export default Wallet;
