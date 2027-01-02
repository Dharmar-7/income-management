import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';

// ─────────────────────────────────────────────────────────────────────────────
// In-app documentation. Two data sets feed the Guide screen:
//   • CHANGELOG  — "What's New", newest first. Add an entry when a feature ships.
//   • GUIDE      — the living manual: what every feature does, grouped by area.
// Both are plain data so keeping the docs current is just editing this file.
// Dates are ISO 'YYYY-MM-DD' so string comparison = chronological comparison.
// ─────────────────────────────────────────────────────────────────────────────

export interface Release { date: string; title: string; points: string[] }

export const CHANGELOG: Release[] = [
  {
    date: '2027-01-03',
    title: '📝 Notes widget: read your notes and jot new ones from the home screen',
    points: [
      'New Notes widget. Long-press your home screen → Widgets → Velora · Notes. Your notes show as the same coloured cards as in the app, pinned first, and the list scrolls.',
      'Tap a note on the widget to open it in full right there and scroll through it. ‹ Notes goes back to the list, and Edit ✎ opens it in Velora. Locked notes show only their title and ask for the password in the app.',
      'Tap ＋ Note to write a new one. A small note card pops up with the keyboard ready; pick a colour and press Save, and you’re back on your home screen with the note on the widget. If saving fails (no signal), your text is kept for next time.',
      'Make it any size. At its smallest (one square) it’s a ＋ Note button. One row tall, it shows ＋ and your latest note. Stretch it bigger to read more of each note.',
      'The widget updates whenever you add, edit, pin or delete a note in Velora.',
    ],
  },
  {
    date: '2027-01-02',
    title: '✨ Smoother everywhere: back button, Undo on deletes, faster adding',
    points: [
      'The Android back button now takes you to the screen you came from, instead of always jumping to Dashboard. Every screen shows its name at the top, and screens opened from More have a ‹ back arrow. If you opened a screen straight from a notification or widget, back takes you to Dashboard instead of closing the app.',
      'If something can’t load (no signal, or the server waking up), screens now say “Couldn’t load” with a Try again button, instead of wrongly showing ₹0 or “No budgets set”. Pull down to refresh now shows its spinner.',
      'Deleting a loan, recurring bill, settlement tab, occasion, document, investment, goal or note now works like Transactions: it disappears and you get a few seconds to Undo.',
      'Forms don’t lose what you typed. A stray tap outside, the back button, ✕ or a swipe asks “Discard changes?” first, with Keep editing or Discard. This includes Notes.',
      'Sheets close with a swipe down from the handle at the top.',
      'Adding a transaction is quicker: the amount box is ready to type, Next on the keyboard moves from field to field, your recent categories show first, and merchant names are suggested as you type (tapping one also picks its usual category). Missing fields are shown in red instead of a pop-up.',
      'Tap through to transactions: Income, Expenses, budget rows and spending categories on Dashboard, report categories, and “See transactions ›” on each budget open the matching list. Calendar bills and EMIs open Recurring or Loans.',
      'Pay EMI shows “Recording…” and can’t be tapped twice. An EMI now shows “Due today!” on its day instead of turning red as overdue from the morning. Success messages are small toasts instead of pop-ups you must close.',
      'Easier to read and tap: tab labels and other tiny text are bigger, buttons like ✕ and 🗑 are easier to hit, and screen readers get proper labels. Dark mode colours fixed on Import, Loans, Recurring and Settlements.',
      'Less empty space at the bottom of lists, and the + buttons sit just above the tab bar. Sign out now asks first.',
      'Fixed: a new investment added between midnight and 5:30 am defaulted to the day before.',
    ],
  },
  {
    date: '2027-01-01',
    title: '🧺 Fund Check, a tidier More menu, habit Archive and better Jobs',
    points: [
      'New 🧺 Fund Check for mutual funds and ETFs. Search any Indian fund by name and Velora pulls its NAV history: 1, 3, 5 and 10-year returns, its worst fall and how long it took to recover, the range of returns over any 3 years, and volatility. It also fills in a Strong/Mixed/Weak scorecard that you can adjust with the fund’s expense ratio and benchmark.',
      'Fund Check also shows what fees cost you over the years (Direct vs Regular, or any two funds), how much two funds overlap when you paste their holdings, and how an ETF differs from an index fund. It is educational only, never a buy or sell call.',
      'Coach, Stock Check and Fund Check now live together under one 💹 Invest entry in More, with a switch at the top. It remembers the one you used last.',
      'The More menu is tidier: a search box at the top (try “fund”, “emi” or “streak”), a Recent row with the last places you opened, and smaller tiles, four to a row. The menu now scrolls when it doesn’t fit.',
      'Recurring bills can now have an amount that changes each time, like Wi-Fi or electricity. Choose 〰 Changes each time and enter a usual amount. When you mark it paid, Velora asks what it really was, records that, and uses it as the estimate for next time. These bills show with ≈ and a “varies” tag.',
      'Transactions: a new 📅 Pick date filter (Filters → When) shows one particular day. Add a To date to see a range, or tap Today or Yesterday.',
      'Fixed: editing a transaction made between midnight and 5:30 am could move it to the day before, and new transactions added in those hours could be dated yesterday. Editing just the category or note now leaves the date and time alone.',
      'Habits: open a habit and tap 🗄️ Archive to take it off your board without losing anything. Its check-ins and streak days are kept, and you can Undo straight away. Long-press a habit to archive it too.',
      'Find them under 🗄️ Archived habits at the bottom of Habits, with how many check-ins and the best streak each had. Tap Restore to bring one back, or 🗑️ to delete it for good.',
      'Jobs now starts on All major markets instead of Remote. You can still pick 🌍 Remote in Location.',
      'When you pick countries such as Japan, you now see jobs from those countries only, with each country getting a fair share, instead of them being buried under worldwide remote posts.',
      'If a picked country has no jobs right now, the results tell you so.',
    ],
  },
  {
    date: '2026-12-28',
    title: '🏦 No more forgotten banks',
    points: [
      'If you add a transaction or import a statement without picking a bank, Velora now asks “Which bank?” first. Tap a bank to save with it, or choose Save without a bank.',
      'Already have transactions with no bank (or the wrong one)? Long-press one on Transactions, tick the rest, and tap 🏦 Set bank to fix them all at once — with Undo.',
    ],
  },
  {
    date: '2026-12-28',
    title: '💳 A cleaner Transactions screen',
    points: [
      'All the filters now live in one ⚙︎ Filters sheet: when (this month, last month, last 3 months, this year), type, bank, category, where it came from, and sort (newest, oldest, biggest, smallest). Active filters show as chips you can tap ✕ on.',
      'A summary at the top shows what you spent and received for whatever is on screen, and how many transactions that is.',
      'Transactions are grouped by day (Today, Yesterday, Mon 22 Dec…) with each day’s total, and the list keeps loading as you scroll — no more Next page buttons.',
      'Cleaner rows. Swipe a row left to delete it, with Undo. Long-press a row to select several, then delete them all at once — one Undo brings them all back.',
    ],
  },
  {
    date: '2026-12-28',
    title: '🗂️ Documents take any file',
    points: [
      'Documents now accept any file type, not just PDFs and photos: Word, Excel, slides, text, zip and more (up to 10 MB).',
      'Each document shows what kind of file it is, and opens in a matching app on your phone.',
    ],
  },
  {
    date: '2026-12-28',
    title: '🧹 Fix names & categories',
    points: [
      'New: Transactions → 🧹 Fix names. It lists every name in your transactions and puts the ones that look wrong first: a UPI ID or “UPI Payment” instead of a name, no real category, or one name filed under different categories.',
      'Fix a whole name in one go: rename it, pick a category, or rename it to a name you already have to merge the two. A ✨ suggestion files it in one tap.',
      'Shared labels like “UPI Payment” cover different people, so you tick the entries that belong together and fix just those.',
      'Tick “Use this for future bank SMS” and new SMS from that UPI ID or name get your name and category automatically. Every fix has an Undo.',
    ],
  },
  {
    date: '2026-12-06',
    title: '🧩 LeetCode Journey',
    points: [
      'Every LeetCode problem I’ve solved, with my own code, its time and space complexity, and an animated step-by-step replay.',
      'Three tabs: Problems, Patterns (one clear page per pattern, with when to use it, a template and a demo) and Review (redo queue and common mistakes).',
      'Phone: More → Life → 🧩 LeetCode. Website: Life → LeetCode Journey.',
    ],
  },
  {
    date: '2026-12-04',
    title: '🏷️ Better names for bank SMS payments',
    points: [
      'IOB SMS now show the person’s name: “Murugan S” instead of “Bank Transaction”, and the sender’s name when money comes in. Their UPI ID and payer remark go in the note.',
      'IOB EMI auto-debits (ECS) are now called “EMI auto-debit” instead of “Bank Transaction”. BHIM cashback shows as “BHIM Cashback”.',
      'TMB SMS only include the other person’s UPI ID, never their name. Rename one (tap it → Edit) and keep “Remember this name” ticked: earlier and future payments from that UPI ID get the same name and category.',
      'Phone-number and QR-code UPI IDs are shown in full (q123456789@ybl) so you can tell them apart.',
    ],
  },
  {
    date: '2026-12-03',
    title: '💻 More of Velora on the website',
    points: [
      'The Velora website now has Settlements, Loans & EMIs and Recurring (Money menu), Habits, Calendar and Documents (Life menu), and Velora Brain, Investment Coach, Stock Check and Safety Net (Plan menu), and News, Jobs, ATS Check, Saved and Watchlist (Explore menu). They work the same way as in the app, and your data is shared.',
      'Brain, Coach, Stock Check and Safety Net use the exact same calculations on both. Your money profile, Safety Net choices, saved jobs and articles, and job tracker are kept per device, so the website keeps its own. Turn on Job Finder in the website’s Settings to see Jobs there. Your Watchlist and job alerts stay managed in the app.',
      'The website’s dashboard shows your bank balance chip, today’s habits to tick off, and upcoming occasions.',
      'The website can also import bank statements (PDF or photo), and its More → Alerts page changes the same alert settings as 🔔 Alerts here. Alerts still arrive on your phone.',
      'The website has its own Guide (More → Guide). Only bank SMS sync and home-screen widgets stay phone-only.',
    ],
  },
  {
    date: '2026-11-22',
    title: '📰 Headlines widget: categories and more stories',
    points: [
      'Tabs at the top of the Headlines widget switch between Top, Markets, Tech and Science. Each widget remembers its tab.',
      'Each tab holds its full list (up to 60 stories for Top) instead of 20.',
      'At the end of the list, “See more in Velora” opens News on the same category.',
    ],
  },
  {
    date: '2026-11-22',
    title: '💰 Bank balances',
    points: [
      'Your total bank balance now sits in the top-right corner of Home. Tap it to see each bank’s balance.',
      'IOB and TMB SMS don’t include the balance, so type each bank’s balance once. Velora keeps it up to date from that bank’s transactions after that.',
      'Each bank shows what you set, when, and how much it has changed since. Tap Update in that list anytime to correct it.',
    ],
  },
  {
    date: '2026-11-22',
    title: '🤝 Settlements: clearer messages and Reopen',
    points: [
      'Every action now confirms itself: creating a tab, adding a send or a return, settling, removing a transaction and deleting a tab.',
      'When a return pays a tab off, you’re told it’s settled and moved to History, with a View button to jump there.',
      'Settled tabs in History have a ↩ Reopen button. It undoes the last return and moves the tab back to Pending.',
    ],
  },
  {
    date: '2026-11-21',
    title: '✅ Tick habits from the home screen',
    points: [
      'The Habits widget is redesigned: a progress bar for today, and a scrollable list of every habit due today with its streak.',
      'Tap the circle next to a habit to mark it done (tap again to undo). It updates instantly and is saved to your account the next time you open Velora.',
      'At midnight the widget starts the new day on its own.',
    ],
  },
  {
    date: '2026-11-18',
    title: '📖 Read full news stories in the app',
    points: [
      'Tapping a headline (in News, Saved, or the Headlines widget) now opens the whole article inside Velora as clean, easy-to-read text.',
      'Shows the source, date, reading time and lead image. Share and Original ↗ are at the top.',
      'Some sites need a subscription or block apps; for those you get what’s available and a button to read it on the site.',
    ],
  },
  {
    date: '2026-11-18',
    title: '🧩 Home-screen widgets',
    points: [
      'Seven Android widgets: Today (spent today, month, budget left), Quick add, Habits, Runway, Due soon (bills and EMIs), Jobs and Headlines.',
      'Add them by long-pressing your home screen → Widgets → Velora. Tap a widget to jump to that part of the app.',
      'They update when you open Velora. Headlines holds 20 stories you can scroll, refreshes on its own every half hour, and has a ↻ button for the latest right away.',
      'Settings → Home-screen widgets → Hide amounts shows ₹ •••• instead of your real numbers.',
    ],
  },
  {
    date: '2026-11-15',
    title: '⇅ Reorder your habits',
    points: [
      'On the Habits board, tap "Reorder" and use the ▲▼ arrows to move any habit up or down. Tap "Done" when finished.',
      'The new order is saved and used everywhere: the weekly board, Streaks & Progress, and the Home card.',
    ],
  },
  {
    date: '2026-11-09',
    title: '📄 See what a statement import skipped',
    points: [
      'After importing a statement, every row that "existed" is now listed with why: same reference number, same name/amount/date, or repeated in the file.',
      'For a reference-number match it shows the transaction it matched (e.g. the SMS one), so you can compare.',
      'Tick any that are really separate payments (like two ₹20 teas on one day) and tap "Add selected anyway".',
      'Bank SMS sync now has Undo: the toast after an automatic sync, and an "Undo this sync" button after a manual one, remove exactly the transactions that sync added.',
      'Same-day duplicate checks for SMS now use the Indian calendar day instead of UTC.',
    ],
  },
  {
    date: '2026-11-08',
    title: '📩 Automatic bank SMS import',
    points: [
      'Bank SMS now import on their own: run "Sync Bank SMS" once (More → Import), then every time you open Velora new IOB / TMB transactions are added automatically.',
      'Only bank SMS leave your phone. Personal messages are never uploaded.',
      'Smarter filtering: OTPs, offers, loan ads, payment requests, due-date reminders and failed payments are ignored.',
      'Two real payments of the same amount on the same day are no longer merged into one.',
      'SMS transactions are tagged to your IOB / TMB bank (with its colour) when the bank name matches.',
      'You can now delete any transaction, including imported ones (🗑️ on each row).',
      'Transactions: new source filter (📩 SMS / ✍️ Manual / 📄 Statement) to see only, say, your SMS-imported transactions.',
      'Fixed: "Sync Bank SMS" crashed with an error instead of reading your messages.',
    ],
  },
  {
    date: '2026-10-05',
    title: '🧠 Velora Brain & 🧭 Investment Coach',
    points: [
      'Velora Brain (More → Money): a private money expert that works on your phone, free, with no AI and nothing sent anywhere.',
      'Ask: type questions like "How much did I spend on food last month?", "Can I afford 50k?" or "What are my subscriptions?" and get answers from your own data.',
      'Insights: this month\'s pace and month-end forecast, what changed vs usual, unusual spends, repeating charges (with price rises), and your savings rate.',
      'Planners: "Can I afford it?", a goal planner with expected returns, and a loan payoff comparison (avalanche vs snowball) showing the interest you\'d save.',
      'Tax: old vs new regime side by side for your income and deductions, with the break-even point.',
      'Investment Coach: rules and maths about investing from your own data, never stock tips or market predictions.',
      'Readiness check: emergency fund, high-interest debt, insurance, then regular investing. It shows which step you\'re on.',
      'Your investment mix vs a target for your age and risk comfort, with rebalancing and too-much-in-one-stock warnings.',
      'Each goal matched to the right kind of investment for its timeline, plus how much to set aside per month.',
      'A money calendar: PPF before the 5th, 80C by 31 March, tax-free gain harvesting, ITR in July, and more, adapted to your tax regime.',
    ],
  },
  {
    date: '2026-10-03',
    title: '🔄 Fresh imports, more job types & countries',
    points: [
      'After you import a statement, Google Pay file, or bank SMS, the Transactions list and dashboard now refresh automatically — no more stale list.',
      'Jobs: two new types to filter by — Freelance and Temporary — for flexible, as-needed work alongside full-time, part-time, contract and internship.',
'Jobs: pick from 80+ countries worldwide (incl. 🇯🇵 Japan, 🇰🇷 Korea, 🇦🇪 UAE) in a new searchable location picker — and select up to 5 at once. Powered by extra job sources beyond the original provider.',
    ],
  },
  {
    date: '2026-09-03',
    title: '✨ Little touches everywhere',
    points: [
      'The app now gives a gentle buzz when you tick a habit, save something, or delete — actions feel confirmed.',
      'A small pop-up (with an Undo) appears when you save, remove or delete, so nothing vanishes silently.',
      'Swipe a saved job, article or application left to remove it — with an Undo if you change your mind.',
      'Lists show soft placeholder cards while loading instead of a blank screen, and re-tapping a tab jumps back to the top.',
      'Jobs remembers your last filters, and a fuller Home greeting greets you by the time of day.',
    ],
  },
  {
    date: '2026-09-02',
    title: '💰 Money alerts, calmer news & a job tracker',
    points: [
      'New alerts: a heads-up before bills & EMIs are due, and a nudge when a budget hits 80% then 100%. Toggle them in More → System → 🔔 Alerts.',
      'Quiet hours: hold job & watchlist pings overnight (10pm–7am) — they arrive in the morning.',
      'News briefing now shows the top headlines (balanced across topics) instead of raw counts.',
      'Job tracker: mark a job Applied, then move it through Interviewing → Offer/Rejected under More → Vault → Saved → Applied.',
    ],
  },
  {
    date: '2026-09-01',
    title: '🔔 Tap-through alerts & job alert setup',
    points: [
      'Tapping a news or job notification now opens the right screen — the matching search or story — instead of just the home page.',
      'Jobs: a new “🌐 All” location that sweeps the major markets worldwide at once.',
      'Set a job alert for any exact filter set (role · company · location · salary · type · experience) — tap “🔔 Alert me” on a search and you’ll be notified when new matches are posted.',
    ],
  },
  {
    date: '2026-08-23',
    title: '👀 Watchlist',
    points: [
      'Follow a company or topic once and get alerted on both fronts — fresh news about it and new jobs matching it.',
      'Add terms in More → System → 👀 Watchlist, or tap “Watch” from a Jobs or News search.',
    ],
  },
  {
    date: '2026-08-23',
    title: '🔖 Bookmarks & a sharper job hunt',
    points: [
      'Save any job or news article with the ☆ — find them all under More → Vault → Saved. Share articles straight from the card.',
      'Jobs: mark listings “Applied”, hide ones you’re not interested in, and load more results as you scroll.',
      'Jobs: sort by Newest or Relevance, and a “Posted within” freshness filter.',
    ],
  },
  {
    date: '2026-08-23',
    title: '🔎 Search & filter News & Jobs',
    points: [
      'Jobs: a new Company field — hunt for roles at a specific employer (e.g. Google, TCS), on its own or alongside a role. Saved company searches get alerts too.',
      'Jobs: a Filters sheet with 20 locations worldwide (remote + every Adzuna country), job type (full-time/part-time/contract/internship), experience and minimum salary.',
      'Jobs: role suggestions as you type — tap one to search instantly.',
      'News: a search box that sweeps every feed — look up a company, ticker or topic and see just the matching stories.',
    ],
  },
  {
    date: '2026-08-23',
    title: '🔔 Reliable notifications',
    points: [
      'Job alerts and a news briefing now come from the server, so they arrive even when the app is fully closed.',
      'New job matches are checked hourly; news is a morning & evening digest — a count, not a buzz per headline.',
      'Choose exactly what you get in More → System → 🔔 Alerts.',
    ],
  },
  {
    date: '2026-08-20',
    title: '📈 Stock Check',
    points: [
      'A new tool: type in a stock’s numbers (P/E, ROE, debt…) and get a Strong / Mixed / Weak read on its fundamentals — with a plain-English reason for every metric.',
      'Sector-aware, so a bank’s heavy debt or an IT firm’s high P/E is judged fairly.',
      'Growth Profile + “Priced for growth?” meters — is it growing, and is that growth already in the price? (Describes the company today — never a price forecast.)',
    ],
  },
  {
    date: '2026-08-20',
    title: '🛟 Safety Net & Emergency Mode',
    points: [
      'See your runway — how many months you could cover essentials if your income stopped today.',
      'Editable emergency fund, an essential-vs-optional spending split, a “trim to extend” what-if, and a first-week action plan.',
      'Flip on Emergency Mode in Settings to lead your Home screen with the survival view.',
      'Retired the old Safe-to-Spend card in favour of this.',
    ],
  },
  {
    date: '2026-08-19',
    title: '💼 Job Finder & 🎯 ATS Check',
    points: [
      'Search jobs worldwide — remote or on-site — save searches, and get alerts when new matches are posted.',
      'ATS Check scores your resume against a job description and flags matched/missing keywords — all on your device.',
      'Both are opt-in: turn them on in Settings → Features.',
    ],
  },
  {
    date: '2026-08-19',
    title: '📰 News',
    points: [
      'A News screen with finance, tech and science headlines in plain language, each with a link to the source.',
    ],
  },
  {
    date: '2026-08-18',
    title: '🔥 Habits, refreshed',
    points: [
      'The Home habits card is now an interactive checklist you can tick off directly, with a cleaner design and an accurate daily count.',
    ],
  },
];

export interface GuideItem { icon: string; title: string; what: string; how?: string }
export interface GuideSection { title: string; items: GuideItem[] }

export const GUIDE: GuideSection[] = [
  {
    title: 'Getting around',
    items: [
      { icon: '🏠', title: 'Home', what: 'Your dashboard — this month’s money, today’s habits, net worth, and (when on) your Safety Net.' },
      { icon: '💎', title: 'The “More” menu', what: 'Tap the centre gem in the tab bar for everything else, grouped into Money, Life, Vault and System.' },
      { icon: '🧩', title: 'Home-screen widgets', what: 'Today, Quick add, Habits, Runway, Due soon, Jobs, Headlines and Notes, right on your Android home screen. Numbers refresh when you open the app. On the Habits widget, tap a habit’s circle to tick it off. On the Notes widget, tap a note to read it in full, or ＋ Note to write one; it resizes from one square up.', how: 'Long-press the home screen → Widgets → Velora. To hide amounts, see Settings → Home-screen widgets.' },
    ],
  },
  {
    title: 'Everyday money',
    items: [
      { icon: '💳', title: 'Transactions', what: 'Every debit and credit. Add them by hand or import a statement, then tag each with a category and bank. Use ⚙︎ Filters to narrow by date, type, bank, category or source; swipe a row left to delete it (with Undo), or long-press to select several and delete them together or 🏦 Set bank on all of them (both with Undo). Saving without a bank asks “Which bank?” first. Tap 🧹 Fix names to clean up names that are UPI IDs, entries with no category, or one name filed under different categories — a whole name at a time, with Undo.' },
      { icon: '💵', title: 'Cash in Hand', what: 'Tracks physical cash separately from bank money.', how: 'Use the Add / Spend buttons on the Home cash card.' },
      { icon: '🎯', title: 'Budgets', what: 'Set a monthly cap per category and watch how much is left.' },
      { icon: '🔄', title: 'Recurring', what: 'Log repeating bills, EMIs and subscriptions so they’re expected, not surprises. Bills that change each month (Wi-Fi, electricity) can be set to 〰 Changes each time: you enter the real amount when you mark them paid.' },
      { icon: '💰', title: 'Bank balances', what: 'Your total bank balance in the top-right corner of Home, with each bank’s balance one tap away.', how: 'Tap the 🏦 Bank chip on Home, then “Set balance” on a bank and type what your bank app shows. Velora moves it forward with that bank’s transactions; tap Update if it ever drifts.' },
      { icon: '🏦', title: 'Loans', what: 'Track each loan’s EMI, what you’ve paid and what’s left.' },
      { icon: '🤝', title: 'Settlements', what: 'Money you owe or are owed by other people — settle up without forgetting.', how: 'Tap ＋ to open a tab, then add sends and returns. A tab moves to History once it’s paid off; use ↩ Reopen there to undo the last return.' },
    ],
  },
  {
    title: 'Grow & invest',
    items: [
      { icon: '💰', title: 'Savings & Investments', what: 'Track SIPs, stocks, FDs, gold and goals, with current value and gain/loss.' },
      { icon: '📊', title: 'Net worth', what: 'Everything you own, trended over time.' },
      { icon: '🧭', title: 'Investment Coach', what: 'Investing guidance from rules and maths: are you ready to invest, how your mix compares to a target for your age, which kind of investment suits each goal, and a month-by-month money calendar. Educational, with no predictions or stock tips.', how: 'More → 💹 Invest → Coach. Set up your money profile (age, risk comfort, tax regime) once. It stays on your phone.' },
      { icon: '📈', title: 'Stock Check', what: 'Enter a stock’s numbers for a Strong/Mixed/Weak read on its fundamentals, plus growth & value meters. Sector-aware, and educational only — not buy/sell advice.', how: 'More → 💹 Invest → Stocks. Grab the figures from a site like Screener.in.' },
      { icon: '🧺', title: 'Fund Check', what: 'Look up any Indian mutual fund or ETF to see its real returns, worst fall, rolling 3-year returns and volatility from its NAV history, with a Strong/Mixed/Weak scorecard. Also: what fees cost you, how much two funds overlap, and ETF vs index fund. Educational only.', how: 'More → 💹 Invest → Funds. Type 3+ letters of the fund’s name and pick the Direct Growth option. Add the expense ratio from the factsheet.' },
    ],
  },
  {
    title: 'Plan & protect',
    items: [
      { icon: '🧠', title: 'Velora Brain', what: 'Your private money expert: ask questions about your money, see insights (pace, unusual spends, repeating charges, savings rate), use planners (afford it? goals, loan payoff) and compare tax regimes. All worked out on your phone from your own data.', how: 'More → Money → Brain. Try "Where did my money go last month?" in the Ask tab.' },
      { icon: '🛟', title: 'Safety Net', what: 'How many months you could cover essentials if income stopped — with ways to stretch it and a first-week plan.', how: 'Set your emergency fund on the screen for an accurate runway.' },
      { icon: '🆘', title: 'Emergency Mode', what: 'A Settings switch that leads your Home with the survival view. Turn it off when you’re back on your feet.' },
      { icon: '📄', title: 'Reports', what: 'Monthly and yearly summaries, your top categories, and a CSV export.' },
      { icon: '📥', title: 'Import', what: 'Turn a PDF or photo of a statement into transactions — parsed on your device, and reviewed before anything is saved. On Android, Sync Bank SMS once and new bank SMS are then added automatically whenever you open the app. When an SMS only has a UPI ID (TMB), rename that transaction once with “Remember this name” and Velora uses your name for that UPI ID from then on.' },
    ],
  },
  {
    title: 'Life',
    items: [
      { icon: '🔥', title: 'Habits', what: 'Build daily habits and keep streaks; tick today’s off straight from Home. Done with a habit? 🗄️ Archive hides it but keeps its history; Restore it any time from Archived habits.' },
      { icon: '📅', title: 'Calendar', what: 'Bills, occasions and reminders on a monthly view.' },
      { icon: '📰', title: 'News', what: 'Finance, tech and science headlines in plain language. Tap one to read the full story inside Velora, as clean text without ads or pop-ups.', how: 'Use the search box to sweep every feed for a company, ticker or topic. Paywalled stories show what’s available plus a button to open the original.' },
      { icon: '🔖', title: 'Saved', what: 'Bookmarked jobs and articles, plus an Applied tab that tracks your job applications through Applied → Interviewing → Offer/Rejected.', how: 'Tap ☆ to save; tap “Mark applied” on a job to track it.' },
      { icon: '📝', title: 'Notes', what: 'Quick notes for anything you want to remember.' },
      { icon: '🗂️', title: 'Documents', what: 'A private vault for receipts, statements and important files — any file type up to 10 MB.' },
    ],
  },
  {
    title: 'Career (opt-in)',
    items: [
      { icon: '💼', title: 'Job Finder', what: 'Search jobs worldwide by role and/or company, filter by location (remote, or pick up to 5 of 80+ countries including Japan, Korea & the UAE), job type (full-time, part-time, contract, freelance, temporary, internship), experience and salary, save searches and get alerts for new matches.', how: 'Turn on in Settings → Features. Starts on All major markets; Remote covers the whole world; picking countries shows jobs from just those countries, from several job sources each.' },
      { icon: '🎯', title: 'ATS Check', what: 'Score your resume against a job description, offline — see matched/missing keywords and concrete fixes.' },
    ],
  },
  {
    title: 'Your account',
    items: [
      { icon: '👀', title: 'Watchlist', what: 'Follow a company or topic and get alerted on both fronts — fresh news about it and new jobs matching it.', how: 'Add terms in More → System → Watchlist, or tap “Watch” from a Jobs/News search.' },
      { icon: '🔔', title: 'Notifications', what: 'Server-sent alerts that arrive even when the app is closed — job matches, a news briefing, bill/EMI reminders, budget warnings, and quiet hours.', how: 'Pick what you get in More → System → Alerts.' },
      { icon: '⚙️', title: 'Settings', what: 'Theme (light/dark), your money-month start day, and feature toggles for Job Finder and Emergency Mode.' },
      { icon: '🔒', title: 'Privacy', what: 'Your data stays in your account, and the extra tools — Stock Check, Safety Net, ATS — run entirely on your device.' },
    ],
  },
];

// ─── "What's new since I last looked" — on-device, zero-Neon ──────────────────
// Stores the newest changelog date the user has seen. Entries dated after it are
// badged NEW. First-ever open sets the baseline silently (no wall of badges).

const SEEN_KEY = 'velora-guide-seen';

export function useGuideSeen() {
  const qc = useQueryClient();

  const { data: lastSeen = null } = useQuery<string | null>({
    queryKey: ['pref', 'guideSeen'],
    queryFn: async () => (await AsyncStorage.getItem(SEEN_KEY)),
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const latestDate = CHANGELOG[0]?.date ?? '';
  const isNew = (date: string) => lastSeen != null && date > lastSeen;
  const unseenCount = lastSeen == null ? 0 : CHANGELOG.filter(r => r.date > lastSeen).length;

  // Call when the Guide is viewed — advances the baseline to the latest release.
  async function markSeen() {
    if (lastSeen === latestDate) return;
    await AsyncStorage.setItem(SEEN_KEY, latestDate);
    qc.setQueryData(['pref', 'guideSeen'], latestDate);
  }

  return { lastSeen, isNew, unseenCount, markSeen };
}
