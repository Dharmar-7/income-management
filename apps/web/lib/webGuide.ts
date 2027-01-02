// The website's Guide: "What's new" + "What everything does". Separate from the
// phone app's guide (apps/mobile/lib/appGuide.ts) because the places differ
// (menus vs. tabs) and some features only exist on the phone.
// CONVENTION: add a WEB_CHANGELOG entry whenever a web feature ships.

export interface Release { date: string; title: string; points: string[] }
export interface GuideItem { icon: string; title: string; what: string; where?: string }
export interface GuideSection { title: string; items: GuideItem[] }

export const WEB_CHANGELOG: Release[] = [
  {
    date: '2027-01-02',
    title: '✨ Smoother everywhere: a phone-friendly menu, Undo on deletes, clickable numbers',
    points: [
      'On a phone or small window, the top bar is now just the logo, ⚙️ and a ☰ button that opens the full menu. It no longer fills a quarter of the screen.',
      'If something can’t load (for example while the server wakes up), pages now say “Couldn’t load” with a Try again button, instead of wrongly showing “No loans tracked”, “No platforms yet” or ₹0.',
      'Deleting a loan, recurring bill, settlement tab, occasion, document, investment, note or note image now works like Transactions: it disappears straight away and you get a few seconds to Undo. Deleting a transaction from its own page now has Undo too.',
      'Long forms no longer vanish when you click outside them by mistake. If you have typed something, Velora asks “Discard your changes?” first. This includes the Notes editor.',
      'Dashboard numbers are clickable: Income, Expenses, each spending category and each month’s bar open the matching transactions. Report categories and budget rows do the same.',
      'Transactions remembers your filters in the address bar. Going back keeps them, and you can bookmark a view like “Food, last month”. Press / to search and N to add a transaction.',
      'Savings Top up and Delete, and Notes pin and archive, are now visible on touch screens (they used to appear only on mouse hover). Browser pop-ups were replaced with Velora’s own dialogs and messages.',
      'Dark mode: no more white flash when a page loads, and the Notes page dialogs and cards are dark now.',
      'Easier to use with a keyboard or screen reader: a clear focus outline, form labels linked to their fields, and each page has its own tab title. Amount boxes bring up the number keypad on phones.',
      'Fixed: cash entries and linked settlement dates could land on the previous day if made between midnight and 5:30 am.',
    ],
  },
  {
    date: '2027-01-01',
    title: '🧺 Fund Check, Settings in the top corner, habit Archive, tidier Transactions, better Jobs',
    points: [
      'New 🧺 Fund Check (Plan → Fund Check) for mutual funds and ETFs. Search any Indian fund by name to see its 1, 3, 5 and 10-year returns, worst fall and recovery, returns over any 3 years and volatility from its NAV history, plus a Strong/Mixed/Weak scorecard. There are also tabs for what fees cost you, how much two funds overlap, and ETF vs index fund. Educational only, never a buy or sell call.',
      'Settings moved from the More menu to a ⚙️ gear at the top right. Click it to switch Light, Dark or System in one tap, or open All settings (Emergency Mode, Job Finder, reports).',
      'Habits: open a habit and press 🗄️ Archive to take it off your board without losing its history or streak days (with Undo). Archived habits are listed at the bottom of Habits, where you can Restore one or delete it for good.',
      'Recurring bills can now have an amount that changes each time, like Wi-Fi or electricity. Choose 〰 Changes each time and enter a usual amount. When you mark it paid, Velora asks what it really was, records that, and uses it as the estimate for next time. These bills show with ≈ and a “varies” tag.',
      'Transactions: click any transaction to edit it right there in the list. No separate page and no Edit button. Change anything, press Save (or Esc to close), and you stay where you were. The full page is still one click away.',
      'Transactions: a new 📅 Pick date filter (Filters → When) shows one particular day. Add a To date to see a range, or use the Today and Yesterday shortcuts.',
      'Transactions: the filters now fold away behind a Filters button with a circled arrow, so the list gets the page. While folded, the filters you have on show as small chips; click ✕ on one to remove it. 🏦 Manage banks moved up next to ☑ Select.',
      'Jobs now starts on All major markets instead of Remote. Picking countries such as Japan shows jobs from those countries only, each getting a fair share, and tells you if one has nothing right now.',
    ],
  },
  {
    date: '2026-12-28',
    title: '🧹 Fix names, a better Transactions page, and more of the app',
    points: [
      'Fix names & categories: open it from the 🧹 Fix names button on Transactions. Rename names that are just a UPI ID, merge duplicates, refile wrong categories, with ✨ suggestions and Undo. It works the same as in the app.',
      'Transactions: filter by when, type, bank, category and where it came from, see what you spent and received for the current filters, and browse by day. Delete any transaction (with Undo), or press ☑ Select to tick several — Shift-click picks a range — and delete them together. Set a transaction’s bank, and add, rename or remove banks.',
      'Savings: Goals are here. Add, edit and delete goals, and add money to them. Investments can be edited in full, have a monthly SIP, and can be linked to the bank payment that funded them.',
      'Dashboard: Net Worth card, your streak and badges, and a birthday/anniversary surprise. Budgets: click a budget to change its amount; removing one now asks first.',
      'Reports: ‹ › to move between months, and ↗ Share report. Settings: Appearance can now follow your computer (System), or stay Light or Dark. Calendar: delete an occasion straight from the list.',
      'Documents take any file type up to 10 MB: Word, Excel, slides, text, zip and more. Files that can’t be previewed safely are offered as a download.',
      'No more forgotten banks: adding a transaction or importing a statement without a bank now asks “Which bank?” first. To fix ones already saved, press ☑ Select on Transactions, tick them, and press 🏦 Set bank (with Undo).',
    ],
  },
  {
    date: '2026-12-04',
    title: '📰 News, Jobs, ATS Check, statement import and alerts',
    points: [
      'News: Top, Markets, Tech and Science headlines, with search. Click a story to read it here, without the publisher’s clutter.',
      'Jobs: search remote and on-site jobs in up to 5 countries, filter by level, type, salary and date, save searches, and mark jobs Applied or Hidden. Track each application from Applied to Offer.',
      'ATS Check: upload your resume and paste a job description to see how well it matches and what to fix.',
      'Jobs and ATS Check are opt-in, like the app: turn on Job Finder in ⚙️ Settings (top-right gear) and they appear under Explore.',
      'Saved jobs and articles, the application tracker and saved searches are kept in this browser. Your Watchlist shows the companies and topics you follow in the app.',
      'Import a bank statement as a PDF or a photo: check the rows Velora found, fix any, then save. Google Pay (Takeout) import is still there.',
      'Rename a payment that shows only a UPI ID (common with TMB SMS) and tick “Remember this name”: every payment from that UPI ID gets the name, on the website and in the app.',
      'Alerts (More → Alerts): choose which notifications your phone gets. The settings are saved on your account, so they apply to the app too.',
    ],
  },
  {
    date: '2026-12-03',
    title: '🧠 Velora Brain, Coach, Stock Check and Safety Net',
    points: [
      'Velora Brain: ask questions about your money, see insights, use the planners and compare tax regimes. Under the new Plan menu.',
      'Investment Coach, Stock Check and Safety Net work the same as in the app. They use the exact same calculations, shared between the app and the website.',
      'Emergency Mode is in Settings. When it’s on, the dashboard leads with your survival view.',
      'Your money profile, emergency fund and essential/optional choices are saved in this browser, not on our server, just like the app keeps them on your phone. Set them once here.',
    ],
  },
  {
    date: '2026-12-03',
    title: '🌱 Habits, Calendar, Documents and this Guide',
    points: [
      'Habits: the weekly board, today’s score, streaks, reorder, and starter habits. Tick today’s habits straight from the dashboard too.',
      'Calendar: birthdays, anniversaries and festivals, plus every bill, EMI and reminder due in the next 60 days. Upcoming occasions also show on the dashboard.',
      'Documents: upload images and PDFs (up to 10 MB), see what’s expiring, and open or download them.',
      'All of these share your data with the phone app.',
    ],
  },
  {
    date: '2026-12-02',
    title: '💰 Settlements, Loans, Recurring and bank balances',
    points: [
      'Settlements, Loans & EMIs and Recurring are under the new Money menu, and work like the phone app.',
      'The 🏦 Bank chip on the dashboard shows your total bank balance; click it to set or update each bank.',
    ],
  },
];

export const WEB_GUIDE: GuideSection[] = [
  {
    title: 'Everyday money',
    items: [
      { icon: '🏠', title: 'Dashboard', what: 'This month’s income, spending and savings, cash in hand, investments, charts, budgets, today’s habits and upcoming occasions.' },
      { icon: '💳', title: 'Transactions', what: 'Every debit and credit. Add them by hand, search, filter, and tag each with a category and bank. When a bank SMS gave only a UPI ID, rename the transaction and keep “Remember this name” ticked: earlier and future payments from that UPI ID get the same name. 🧹 Fix names cleans up many at once. To delete several, press ☑ Select, tick them (Shift-click picks a range) and press Delete — you get a few seconds to Undo. The same Select mode has 🏦 Set bank to fix the bank on many at once.' },
      { icon: '💵', title: 'Cash in hand', what: 'Tracks physical cash separately from bank money.', where: 'Add / Spend buttons on the dashboard cash card.' },
      { icon: '🏦', title: 'Bank balances', what: 'Your total bank balance. Type each bank’s balance once; Velora moves it forward with that bank’s transactions.', where: 'The 🏦 Bank chip, top-right of the dashboard.' },
      { icon: '🎯', title: 'Budgets', what: 'A monthly cap per category, and how much is left.', where: 'Money → Budgets' },
      { icon: '📅', title: 'Recurring', what: 'Bills, subscriptions, rent and salary on a schedule. Mark one paid and link the bank transaction so it isn’t counted twice. Bills that change each month (Wi-Fi, electricity) can be set to 〰 Changes each time: you enter the real amount when you mark them paid.', where: 'Money → Recurring' },
      { icon: '🏦', title: 'Loans & EMIs', what: 'Each loan’s EMI, what you’ve paid and what’s left, with an EMI estimate when you add one.', where: 'Money → Loans & EMIs' },
      { icon: '🔄', title: 'Settlements', what: 'Money lent to or borrowed from people. Linked transactions stay out of your income and expenses.', where: 'Money → Settlements. A tab moves to History once paid; use ↩ Reopen there to undo the last return.' },
      { icon: '📈', title: 'Savings & investments', what: 'Savings goals, plus SIPs, stocks, FDs, gold and platforms, with current value and gain or loss.', where: 'Money → Savings' },
    ],
  },
  {
    title: 'Plan & protect',
    items: [
      { icon: '🧠', title: 'Velora Brain', what: 'Your private money expert: ask questions about your money, see insights (pace, unusual spends, repeating charges, savings rate), use planners (can I afford it? goals, loan payoff) and compare tax regimes. Worked out from your own data with rules and maths.', where: 'Plan → Velora Brain. Try “Where did my money go last month?” in Ask.' },
      { icon: '🧭', title: 'Investment Coach', what: 'Are you ready to invest, how your mix compares to a target for your age, which kind of investment suits each goal, and a month-by-month money calendar. Educational, with no predictions or stock tips.', where: 'Plan → Investment Coach. Set up your money profile once in this browser.' },
      { icon: '📈', title: 'Stock Check', what: 'Enter a stock’s numbers for a Strong/Mixed/Weak read on its fundamentals, plus growth and value meters. Sector-aware and educational only, not buy/sell advice.', where: 'Plan → Stock Check. Get the figures from a site like Screener.in.' },
      { icon: '🧺', title: 'Fund Check', what: 'Look up any Indian mutual fund or ETF to see its real returns, worst fall, rolling 3-year returns and volatility from its NAV history, with a Strong/Mixed/Weak scorecard. Also: what fees cost you, how much two funds overlap, and ETF vs index fund. Educational only.', where: 'Plan → Fund Check. Type 3+ letters of the fund’s name and pick the Direct Growth option.' },
      { icon: '🛟', title: 'Safety Net', what: 'How many months you could cover essentials if income stopped, with ways to stretch it and a first-week plan.', where: 'Turn on Emergency Mode in ⚙️ Settings (top-right gear), then Plan → Safety Net. Set your emergency fund there for an accurate runway.' },
      { icon: '🆘', title: 'Emergency Mode', what: 'Leads your dashboard with the survival view. Turn it off when you’re back on your feet.', where: '⚙️ Settings (top-right gear)' },
    ],
  },
  {
    title: 'Explore',
    items: [
      { icon: '📰', title: 'News', what: 'Headlines from Indian and global business desks, tech and science, refreshed every few minutes. Search any company or topic, save stories, and read them here.', where: 'Explore → News' },
      { icon: '💼', title: 'Jobs', what: 'Remote and on-site jobs from several job boards, in up to 5 countries at once. Filter, sort, save searches, save jobs, and mark them Applied or Hidden.', where: 'Turn on Job Finder in ⚙️ Settings (top-right gear), then Explore → Jobs.' },
      { icon: '📋', title: 'Application tracker', what: 'Each job you track moves from Applied to Interviewing to Offer or Rejected.', where: 'Track a job from Jobs; see them all in Explore → Saved.' },
      { icon: '🎯', title: 'ATS Check', what: 'Upload your resume (PDF or image) and paste a job description. You get a match score, missing keywords and fixes.', where: 'Explore → ATS Check (with Job Finder on).' },
      { icon: '🔖', title: 'Saved', what: 'Jobs and articles you starred, in this browser.', where: 'Explore → Saved' },
      { icon: '👀', title: 'Watchlist', what: 'The companies and topics you follow. Open their latest news or jobs in one click.', where: 'Explore → Watchlist. Add or remove terms in the phone app, which also sends the alerts.' },
    ],
  },
  {
    title: 'Life',
    items: [
      { icon: '🔥', title: 'Habits', what: 'Build daily habits and keep streaks. Click a box on the weekly board: ✅ done, then 🟡 partly, then empty. Done with a habit? 🗄️ Archive hides it but keeps its history; Restore it any time from Archived habits.', where: 'Life → Habits, or tick today’s from the dashboard.' },
      { icon: '📅', title: 'Calendar', what: 'Birthdays, anniversaries, festivals and memorials, plus bills, EMIs and reminders for the next 60 days.', where: 'Life → Calendar' },
      { icon: '🗂️', title: 'Documents', what: 'A private vault for insurance, IDs, warranties and receipts (any file type), with expiry warnings.', where: 'Life → Documents' },
      { icon: '📝', title: 'Notes', what: 'Quick notes for anything you want to remember.', where: 'Life → Notes' },
    ],
  },
  {
    title: 'Reports & data',
    items: [
      { icon: '📄', title: 'Reports', what: 'Monthly and yearly summaries and your top categories.' },
      { icon: '📥', title: 'Import', what: 'Bring in past transactions from a bank statement (PDF or photo) or a Google Pay Takeout file. You check every row before anything is saved.', where: 'More → Import' },
      { icon: '🔔', title: 'Alerts', what: 'Choose what your phone is notified about: new job matches, a news briefing, bills and EMIs due, budget warnings, and quiet hours overnight.', where: 'More → Alerts. Saved on your account; the notifications arrive in the phone app.' },
      { icon: '⚙️', title: 'Settings', what: 'Report preferences and account settings.', where: 'The ⚙️ gear at the top right: Light, Dark or System in one tap, and All settings for Emergency Mode, Job Finder and reports.' },
    ],
  },
  {
    title: 'Only in the phone app',
    items: [
      { icon: '🔒', title: 'Phone only', what: 'Bank SMS auto-sync and home-screen widgets need the Android app. Occasion reminders and alerts also arrive on the phone.' },
    ],
  },
];

const SEEN_KEY = 'velora-web-guide-seen';

// Newest changelog date the viewer has seen (per browser). null = first visit.
export function readGuideSeen(): string | null {
  try { return localStorage.getItem(SEEN_KEY); } catch { return null; }
}

export function markGuideSeen() {
  try { localStorage.setItem(SEEN_KEY, WEB_CHANGELOG[0]?.date ?? ''); } catch { /* private mode */ }
}
