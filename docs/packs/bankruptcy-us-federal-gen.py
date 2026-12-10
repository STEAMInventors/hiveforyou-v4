"""Generates bankruptcy-us-federal 0.1.0 (hive.domain-pack-source/1) and its companion files.
Source of truth: claude/HiveForYou-BANKRUPTCY-PACK-V2.md (design) and HiveForYou-BANKRUPTCY-FLOW.md (R-001 emails).
Run: python3 -I gen.py <outdir>
"""
import json, sys, os

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
D = []          # definitions
AUTH = {}       # citation -> register row

RR = {"op": "REVIEW_REQUIRED"}
def doc_present(i): return {"op": "DOCUMENT_PRESENT", "documentKindId": i}
def any_(*c): return {"op": "ANY", "conditions": list(c)}
def not_(c): return {"op": "NOT", "condition": c}
FILED = any_(doc_present("document:filed-petition"), doc_present("document:notice-of-case"))
PREFILING = not_(FILED)
PLAN = any_(doc_present("document:plan"), doc_present("document:trustee-objection"))
CASELIFE = any_(doc_present("document:confirmation-order"), doc_present("document:monthly-operating-report"), doc_present("document:discharge-order"))

def ref(cite, kind="REFERENCE"):
    AUTH.setdefault(cite, {"citation": cite, "kind": kind, "status": "UNVERIFIED", "verifiedOn": None})
    return {"kind": kind, "citation": cite}

# ---------------------------------------------------------------- entities
def ent(i, label, fields):
    D.append({"id": "entity:" + i, "kind": "entity", "label": label,
              "fields": [dict({"id": f, "valueType": t}, **({"required": True} if r else {})) for f, t, r in fields]})
T, N, DT, B, M = "TEXT", "NUMBER", "DATE", "BOOLEAN", "MONEY"
ent("debtor", "Debtor (a person or business that files)", [("displayName", T, 1), ("kind", T, 1), ("entityType", T, 0), ("ownershipPercent", N, 0), ("einLast4", T, 0), ("principalAddress", T, 0), ("spouseFiling", B, 0), ("employeeCount", N, 0), ("wagesOwedAtPetition", M, 0)])
ent("non-filing-spouse", "Spouse who is not filing", [("displayName", T, 1), ("coOwnsResidence", B, 0)])
ent("case-filing", "Bankruptcy case (one per debtor)", [("chapter", T, 1), ("subchapterVElected", B, 0), ("petitionDate", DT, 0), ("caseNumber", T, 0), ("district", T, 0), ("jointlyAdministered", B, 0), ("extendedSchedulesDueDate", DT, 0), ("debtorName", T, 0)])
ent("prior-filing", "Earlier bankruptcy", [("chapter", T, 1), ("filedDate", DT, 0), ("dischargeDate", DT, 0), ("dismissedDate", DT, 0)])
ent("counseling-certificate", "Credit counseling certificate", [("completedDate", DT, 1), ("provider", T, 0), ("district", T, 0), ("debtorName", T, 0)])
ent("education-certificate", "Debtor education certificate", [("completedDate", DT, 1), ("debtorName", T, 0)])
ent("claim", "Debt (one obligation)", [("creditorName", T, 1), ("originalCreditor", T, 0), ("accountLast4", T, 0), ("balance", M, 0), ("clientListedBalance", M, 0), ("statementBalance", M, 0), ("balanceAsOf", DT, 0), ("dateOpened", DT, 0), ("party", T, 0), ("purpose", T, 0), ("secured", B, 0), ("collateral", T, 0), ("disputed", B, 0), ("contingent", B, 0), ("unliquidated", B, 0), ("coDebtor", T, 0), ("personalGuarantee", B, 0), ("priorityType", T, 0)])
ent("creditor-party", "Creditor or notice party", [("name", T, 1), ("address", T, 0), ("role", T, 0)])
ent("asset", "Thing owned (inventory row)", [("description", T, 1), ("location", T, 0), ("category", T, 0), ("value", M, 0), ("lienAmount", M, 0), ("owner", T, 0), ("debtorSharePercent", N, 0)])
ent("real-property", "Real estate", [("address", T, 1), ("value", M, 0), ("valueSource", T, 0), ("totalLienBalance", M, 0), ("mortgageBalance", M, 0), ("helocBalance", M, 0), ("titleHolders", T, 0), ("isResidence", B, 0)])
ent("vehicle", "Vehicle", [("yearMakeModel", T, 1), ("value", M, 0), ("loanBalance", M, 0), ("titleHolders", T, 0)])
ent("bank-account", "Bank account", [("institution", T, 1), ("last4", T, 0), ("owner", T, 0), ("openedDate", DT, 0), ("closedDate", DT, 0), ("balanceAtPetition", M, 0), ("dipStatus", T, 0)])
ent("income-source", "Income", [("source", T, 1), ("kind", T, 0), ("grossMonthly", M, 0), ("frequency", T, 0), ("variablePart", T, 0), ("earnerName", T, 0)])
ent("household-expense", "Household expense", [("category", T, 1), ("monthlyAmount", M, 0)])
ent("tax-return", "Tax return", [("taxYear", T, 1), ("party", T, 0), ("filedDate", DT, 0), ("returnType", T, 0)])
ent("lawsuit", "Lawsuit", [("court", T, 1), ("caseNumber", T, 0), ("plaintiff", T, 0), ("servedDate", DT, 0), ("responseDeadline", DT, 0), ("stage", T, 0), ("otherCounsel", T, 0), ("debtorName", T, 0)])
ent("garnishment-levy", "Garnishment or levy", [("issuer", T, 1), ("servedDate", DT, 0), ("answerDeadline", DT, 0), ("amount", M, 0)])
ent("executory-contract", "Lease or ongoing contract", [("counterparty", T, 1), ("currentHolder", T, 0), ("contractType", T, 0), ("contractDate", DT, 0), ("latestLetterDate", DT, 0), ("monthlyAmount", M, 0), ("amountDemanded", M, 0), ("assumeOrReject", T, 0)])
ent("insurance-policy", "Insurance policy", [("carrier", T, 1), ("policyType", T, 0), ("policyLast4", T, 0), ("trusteeNamed", B, 0)])
ent("business-financials", "Business financial statement", [("statementKind", T, 1), ("periodEnd", DT, 0)])
ent("court-event", "Meeting or hearing", [("eventKind", T, 1), ("eventDate", DT, 0), ("mode", T, 0)])
ent("plan", "Plan", [("filedDate", DT, 0), ("version", T, 0), ("termMonths", N, 0), ("monthlyPayment", M, 0), ("unsecuredDividendPercent", N, 0)])

def rel(i, label, a, b):
    D.append({"id": "relationship:" + i, "kind": "relationship", "label": label, "fromEntityId": "entity:" + a, "toEntityId": "entity:" + b, "evidenceRequired": True})
rel("claim-owed-by-debtor", "Debt is owed by this debtor", "claim", "debtor")
rel("claim-held-by", "Debt is now held by this creditor", "claim", "creditor-party")
rel("claim-secured-by-property", "Debt is secured by this real estate", "claim", "real-property")
rel("claim-secured-by-vehicle", "Debt is secured by this vehicle", "claim", "vehicle")
rel("lawsuit-on-claim", "Lawsuit is about this debt", "lawsuit", "claim")
rel("garnishment-from-lawsuit", "Garnishment comes from this lawsuit", "garnishment-levy", "lawsuit")
rel("account-of-debtor", "Account belongs to this debtor", "bank-account", "debtor")
rel("asset-of-debtor", "Thing is owned by this debtor", "asset", "debtor")
rel("contract-of-debtor", "Contract binds this debtor", "executory-contract", "debtor")
rel("filing-of-debtor", "Case is this debtor's", "case-filing", "debtor")
rel("certificate-for-filing", "Certificate is for this case", "counseling-certificate", "case-filing")
rel("event-in-filing", "Meeting is in this case", "court-event", "case-filing")
rel("plan-in-filing", "Plan is in this case", "plan", "case-filing")

# ---------------------------------------------------------------- checks
CHECKS = []
def chk(i, label, evidence, cite=None, kind="REFERENCE", question=None, audiences=None):
    d = {"id": "check:" + i, "kind": "check", "label": label, "criterion": RR, "evidenceDescription": evidence}
    if question: d["question"] = question
    if audiences: d["audiences"] = audiences
    if cite: d["authority"] = ref(cite, kind)
    D.append(d); CHECKS.append(i)
PRO = ["professional"]
# Triage gates (staff only)
chk("TR1", "Each debtor is identified as a person, a business (with its type), or a family farmer or fisher", "Questionnaires, formation papers or the client's statement", "11 U.S.C. 101(41), 109", audiences=PRO)
chk("TR2", "The client's goal is stated: close things down, or keep the business or property and pay over time", "Client statement or intake notes", "observation", "OBSERVATION", audiences=PRO)
chk("TR3", "Noncontingent, liquidated debts are totalled for each debtor, with business debt and consumer debt shown separately", "Reconciled debt list (chain CH1) with party and purpose on each debt; computed C12, C13", "11 U.S.C. 101(51D), 109(e)", audiences=PRO)
chk("TR3a", "Chapter 13 debt limit: combined debt is below the limit in force on the filing date ($2,750,000 for cases filed on or after 2026-11-10; separate secured and unsecured limits before that)", "Debt totals (TR3) and the target or actual filing date", "11 U.S.C. 109(e); Bankruptcy Threshold Adjustment Act (2026)", audiences=PRO)
chk("TR3b", "Subchapter V: total debt is at or below the limit in force on the filing date ($7,500,000 for cases filed on or after 2026-11-10) and at least half of it came from business activity", "Debt totals by purpose (C13). The half-or-more share is judged by the professional: the pack cannot divide.", "11 U.S.C. 1182(1), 101(51D); Bankruptcy Threshold Adjustment Act (2026)", audiences=PRO)
chk("TR4", "Equity in each owned property is shown as value minus liens, for the debtor's own share", "Property value and its source, lien balances, title holders, owner share (C14). Exemptions come only from the professional's addendum; without one, exemptions are the professional's judgment.", "11 U.S.C. 522(b)", audiences=PRO)
chk("TR5", "Income for the six months before filing and household size are stated, and whether the debts are mostly consumer debts", "Pay stubs, income list, household size, debt purpose split", "11 U.S.C. 707(b), 101(10A)", audiences=PRO)
chk("TR6", "Every earlier bankruptcy is listed with its chapter and its filing, discharge or dismissal dates, or the client says there were none", "Client statement or court papers", "11 U.S.C. 727(a)(8), 1328(f), 362(c)(3)-(4)", audiences=PRO)
chk("TR7", "Home or car arrears, tax debts, support, student loans, co-signed debts and personal guarantees are each flagged", "Loan papers, tax notices, credit report, debt list", "11 U.S.C. 1322(b)(5), 1301, 507(a)", audiences=PRO)
chk("TR8", "Every lawsuit, judgment, garnishment, levy or foreclosure has its served date and next deadline", "Court papers (chain CH2); computed C2", "11 U.S.C. 362(a), 521(a)(1)(B)(iii)", question="Is anyone suing you, garnishing your pay, or freezing an account? Please send any papers you were served with.")
chk("TR9", "The fee quote and the target filing date are recorded", "Engagement letter or staff note", "firm practice", "PROFESSIONAL_PRACTICE", audiences=PRO)
# Pre-filing
chk("I1", "Each person filing has a credit counseling certificate from the 180 days before the filing date, from a course approved for this district", "Certificate completion date and district; computed C1", "11 U.S.C. 109(h)(1), 521(b)(1)", question="Your counseling certificate is missing, more than 180 days old, or for another district. Can you take the course again and send the new certificate?")
chk("I2", "The planned filing date is before the earliest lawsuit, garnishment or levy deadline", "Deadlines (TR8, C2) and the target date (TR9)", "firm practice", "PROFESSIONAL_PRACTICE", audiences=PRO)
chk("I3", "Every account on the credit report is on the client's debt list, or is marked closed or paid", "Chain CH1; credit report lines against list rows", "11 U.S.C. 521(a)(1)(A)", question="This account is on your credit report but not on your list. Do you still owe it?")
chk("I3a", "Every debt on the client's list has a statement, report line or letter behind it", "Chain CH1", "11 U.S.C. 521(a)(1)(A)", question="Do you have a statement or letter for this debt?")
chk("I3b", "Tax agencies are listed as possible creditors, as the firm requires", "Debt list", "firm practice", "PROFESSIONAL_PRACTICE", audiences=PRO)
chk("I4", "A debt sold to a buyer or collector is listed under the current holder, with the original lender kept as a name", "Credit report 'sold to' or 'assigned to' lines; collector letters", "11 U.S.C. 521(a)(1)(A); firm practice", question="This debt now seems to belong to a collection company. Have you had letters from them?")
chk("I4a", "People who only need to be told about the case (a realtor, an agent) are kept separate from people owed money", "Letters naming an agent; debt list roles", "firm practice", "PROFESSIONAL_PRACTICE", audiences=PRO)
chk("I5", "Each debt is assigned to a debtor (the person, the business, or both) and has a purpose (business, personal or mixed), even when it is called a personal loan", "Party and purpose on every debt row", "11 U.S.C. 101(8), 101(51D); firm practice", question="Is this debt in your name, your business's name, or both? Was it used for the business, even partly?")
chk("I5a", "Each secured debt names what secures it", "Loan and security papers", "11 U.S.C. 521(a)(1)(B)(i)", question="What property secures this loan?")
chk("I6", "Federal tax returns for the last two years are in the file for each debtor that files returns; a business that files no return of its own says so", "Returns by year and party; disregarded-entity statement", "11 U.S.C. 521(e)(2)(A)(i)", question="Please send your federal tax returns for the last two years. Does the business file its own return?")
chk("I7", "The lease or contract in the file is the current one, and the current landlord or holder is known", "Contract date against later letters (C3)", "observation", "OBSERVATION", question="Is this still the current lease, and who is the landlord now?")
chk("I8", "Pay stubs cover the 60 days before filing", "Pay stub dates", "11 U.S.C. 521(a)(1)(B)(iv)", question="Please send your pay stubs for the last two months.")
chk("I9", "Photo ID and proof of Social Security number are in the file, and the numbers on the petition match them", "ID images; petition identity page", "firm practice", "PROFESSIONAL_PRACTICE", question="Please send a photo ID and your Social Security card.")
chk("I10", "The amount on the client's list and the amount on the statement agree for each debt", "Same debt, two amounts (C15)", "observation", "OBSERVATION", question="Your list and the statement show different amounts for this debt. Which is current?")
chk("I11", "The draft petition agrees with the records: names, numbers, debts, disputed marks, values", "Draft petition against the debt list (chain CH1, last link)", "observation", "OBSERVATION", audiences=PRO)
chk("I12", "Signature pages are signed in ink, and the originals were mailed to the firm", "Signed pages; client's note that originals were mailed", "firm practice", "PROFESSIONAL_PRACTICE", question="Please sign the pages in ink, scan them back, and mail the originals to the firm.")
chk("I13", "The client's written permission to file is recorded after they reviewed the final version", "Client message or signed approval dated after the last draft", "firm practice", "PROFESSIONAL_PRACTICE", question="Have you read the final version, and do we have your OK to file?")
chk("I14", "Estimated total assets and total debts are stated as a range for each debtor", "Client statement or asset and debt totals", "Official Form 101 and 201 (estimated assets and liabilities)", question="Roughly what is everything you own worth, and the business separately? A range is fine.")
chk("I15", "The list of largest unsecured creditors is prepared for each debtor in a Chapter 11 case (secured loans such as a mortgage are not on it)", "Largest-creditors list against the debt list", "Fed. R. Bankr. P. 1007(d); Official Forms 104 and 204", audiences=PRO)
chk("B1", "The business's exact legal name, EIN and owners with percentages are stated", "Formation papers, EIN letter, ownership statement", "firm practice", "PROFESSIONAL_PRACTICE", question="What is the business's exact legal name, its EIN, and who owns it? Is it 100 percent yours?")
chk("B2", "A small business debtor has its latest balance sheet, statement of operations, cash-flow statement and federal return, or a sworn statement that none were prepared", "Those papers or the statement", "11 U.S.C. 1116(1), 1187(a)", question="Does the business have a balance sheet, a profit and loss statement, a cash-flow statement or its own tax return?")
chk("B3", "The business bank balance on the filing date is shown", "Statement or screenshot dated on or near the filing date", "firm practice", "PROFESSIONAL_PRACTICE", question="Please send the business account balance as of the filing date.")
chk("B4", "Money owed to the business and what the business owns (inventory, equipment) are stated, or stated as none", "Statement or list", "11 U.S.C. 521(a)(1)(B)(i)", question="Is the business owed any money right now? What does it own, and roughly what is it worth?")
chk("B5", "The business's current address and principal place of business are stated", "Statement or papers", "firm practice", "PROFESSIONAL_PRACTICE", question="Where does the business operate now?")
chk("B6", "A signed resolution or consent authorizing the business to file is in the file", "Signed resolution or consent minutes", "firm practice", "PROFESSIONAL_PRACTICE", question="Please sign the resolution that lets the business file.")
chk("B7", "The business's ownership disclosures are ready to file with its petition (list of equity holders, corporate ownership statement)", "Disclosure pages in the draft", "Fed. R. Bankr. P. 1007(a)(1), (a)(3), 7007.1", audiences=PRO)
chk("B8", "Wages and payroll taxes owed on the filing date are stated, or stated as none, and the number of employees is known", "Client statement or payroll records", "11 U.S.C. 507(a)(4), (a)(8)", question="Did the business owe any wages or payroll taxes on the filing date? How many people work for it?")
# First 30 days
chk("P1", "The meeting of creditors date is known and falls in the window after the filing date (21 to 40 days in Chapter 7 and 11, 21 to 50 in Chapter 13)", "Notice of case; computed C4, C5", "Fed. R. Bankr. P. 2003(a)")
chk("P2", "Schedules and the statement of financial affairs are filed within 14 days of the filing date, or by the extended date the court allowed", "Filing date; any order extending time; computed C6", "Fed. R. Bankr. P. 1007(c)")
chk("P3", "In Chapter 11, each debtor's bank accounts were converted to debtor-in-possession accounts, or the court allowed the existing accounts", "Bank letter or court order", "U.S. Trustee Chapter 11 operating guidelines", question="Have your accounts been changed to debtor-in-possession accounts, or did the court let you keep them?")
chk("P4", "Statements for the 90 days before filing cover every account in each debtor's name, including accounts closed in that time, with copies of checks", "Account list against statements and their dates", "U.S. Trustee Chapter 11 operating guidelines", question="Please send statements for every account for the 90 days before filing, including closed accounts and copies of checks.")
chk("P5", "In Chapter 11, insurance policies name the trustee, and proof of each policy is in the file", "Declarations pages", "U.S. Trustee Chapter 11 operating guidelines", question="Please send your insurance pages. Your insurer will need to name the trustee.")
chk("P6", "The small business documents were filed with the petition or within the time allowed", "Filing record of the 1116 documents", "11 U.S.C. 1116(1), 1187(a)", audiences=PRO)
chk("P7", "The U.S. Trustee forms for the initial interview are signed (attachments, worksheets, the section 1115 certification for a person, tax liability certifications)", "Signed forms", "U.S. Trustee initial debtor interview requirements", question="Please sign and return the U.S. Trustee forms.")
chk("P8", "Pay to the owner or officer for the last 12 months, and the pay planned during the case, are stated", "Officer statement and resume", "U.S. Trustee initial debtor interview requirements", question="What has the business paid you in the last year, and what do you plan to pay yourself during the case?")
chk("P9", "The room-by-room list of things owned gives each item a value, a location, any debt on it and who owns it; joint items are counted at the debtor's share, and the non-filing spouse's own items are left out", "Inventory rows with owner and share", "11 U.S.C. 521(a)(1)(B)(i); Official Form 106A/B", question="For each room, list what you own, what it would sell for at an estate sale, and whether it is yours, your spouse's, or shared.")
chk("P10", "Household income and expenses are complete", "Income and expense forms", "11 U.S.C. 521(a)(1)(B)(ii); Official Forms 106I and 106J", question="Please fill in your household income and monthly expenses.")
chk("P11", "The statement of financial affairs is answered for each debtor, including income for this year and the two years before by source, and property held for someone else", "SOFA answers", "11 U.S.C. 521(a)(1)(B)(iii); Official Forms 107 and 207", question="Please answer the financial history questions, including your income by year and anything you are holding for someone else.")
chk("P12", "The latest tax return is given to the trustee at least 7 days before the first meeting of creditors", "Proof of delivery and the meeting date", "11 U.S.C. 521(e)(2)(A)")
chk("P13", "Means test inputs are in the file when the means test applies", "Six months of income; household size", "11 U.S.C. 707(b); Official Forms 122A and 122C", audiences=PRO)
chk("P14", "Schedules and the statement of financial affairs are filed", "Filed copies", "11 U.S.C. 521(a)(1)", audiences=PRO)
# Plan and case life
chk("PL1", "The plan was filed on time: within 14 days of filing in Chapter 13, within 90 days in Subchapter V", "Plan filing date; computed C7, C10", "Fed. R. Bankr. P. 3015(b); 11 U.S.C. 1189(b)")
chk("PL2", "Income projections cover the whole plan term", "Projections and plan term", "11 U.S.C. 1191(c)", audiences=PRO)
chk("PL3", "Each trustee or creditor objection to the plan has a recorded response", "Objections and responses", "observation", "OBSERVATION", audiences=PRO)
chk("PL4", "The first Chapter 13 plan payment was made within 30 days of filing", "Payment proof; computed C8", "11 U.S.C. 1326(a)(1)")
chk("PL5", "The Subchapter V status conference is set within 60 days of filing, and the debtor's report was filed 14 days before it", "Notice of conference; report; computed C9", "11 U.S.C. 1188(a), (c)", audiences=PRO)
chk("CL1", "Monthly operating reports are filed for every month since filing, with none missing", "Operating reports by month", "11 U.S.C. 1187(b), 704(a)(8)", question="Please send this month's operating report information.")
chk("CL2", "The second course (debtor education) is completed before discharge", "Education certificate", "11 U.S.C. 727(a)(11), 1328(g)", question="Have you taken the second course? Please send the certificate.")

# ---------------------------------------------------------------- documents
def doc(i, label, plain, aliases, holder, htype, ask, settles, timing, applies, objective_gate=None):
    d = {"id": "document:" + i, "kind": "document", "label": label, "aliases": aliases, "appliesWhen": RR,
         "settlesCheckIds": ["check:" + s for s in settles], "timingDescription": timing,
         "applicabilityDescription": applies, "plainLabel": plain, "holder": holder, "holderType": htype}
    if ask is not None:
        mode = ask[0]
        d["customerRequest"] = {"mode": "never"} if mode == "never" else {"mode": mode, "priority": ask[1], "why": ask[2]}
    D.append(d)
C, CO, TP, CR = "ASKER_OR_CLIENT", "COUNSEL", "THIRD_PARTY", "COURT_RECORD"
# Triage
doc("intake-questionnaire-personal", "Personal debtor questionnaire", "Your questionnaire about you and your household", ["non-business debtor questionnaire", "personal questionnaire", "intake questionnaire"], "You", C, ("ask", 1, "It gives your attorney the basic facts they need to review your situation."), ["TR1", "TR2", "TR5", "TR6", "TR7"], "Before the review.", "Always. Triage.")
doc("intake-questionnaire-business", "Business debtor questionnaire", "Your questionnaire about the business", ["business debtor questionnaire", "business questionnaire"], "You", C, ("ask", 1, "It tells your attorney how the business is set up and what it owes."), ["TR1", "B1"], "Before the review.", "Only when a business may file. Triage.")
doc("creditor-list-client", "Client's list of creditors", "Your list of everyone you owe", ["creditor list", "list of creditors", "debt spreadsheet", "creditor spreadsheet"], "You", C, ("ask", 1, "Every debt has to be on the filing, or it may not be wiped out. For each one, say whose name it is in and what it was used for."), ["TR3", "I3", "I3a", "I5"], "Before the review; updated before filing.", "Always.")
doc("credit-report", "Credit report", "A credit report from any one bureau", ["credit report", "equifax", "experian", "transunion"], "You", C, ("ask", 1, "We compare it with your list so no debt is missed."), ["I3", "I4"], "Before filing.", "Each person filing.")
doc("home-value-evidence", "Home value and loan statements", "Your home's value and your latest mortgage and home-equity statements", ["tax assessment", "property tax bill", "appraisal", "zillow", "mortgage statement", "heloc statement"], "You", C, ("ask", 2, "Your attorney needs to know how much of your home you own outright."), ["TR4", "I5a"], "Before the review.", "Only when the client owns real estate.")
doc("pay-stubs-6mo", "Pay stubs for six months", "Your pay stubs for the last six months", ["pay stubs", "payment advices", "earnings statements"], "You", C, ("ask", 2, "Your income over the last six months is part of the review."), ["TR5", "I8"], "Before filing; must cover the 60 days before filing.", "A person with wages.")
doc("lawsuit-papers", "Lawsuit, judgment, garnishment or levy papers", "Any court papers you were served with", ["summons", "complaint", "motion for summary judgment", "judgment", "garnishment", "levy", "writ"], "You", CR, ("ask", 1, "Court deadlines can decide when the case is filed."), ["TR8", "I2"], "As soon as possible.", "When anyone is suing, garnishing or levying.")
doc("prior-bankruptcy-papers", "Papers from an earlier bankruptcy", "Papers from any earlier bankruptcy", ["prior bankruptcy", "discharge order", "dismissal order"], "You", CR, ("ifYouHaveIt", 3, "An earlier case can change what is possible now."), ["TR6"], "Before the review.", "Only when there was an earlier case.")
# Pre-filing
doc("engagement-letter", "Engagement letter", "Your signed engagement letter", ["engagement letter", "retainer agreement", "fee agreement"], "Your attorney", CO, ("ask", 1, "It confirms the work your attorney is doing and the fee."), ["TR9"], "Before work starts.", "Always. A firm addendum may replace the wording.")
doc("counseling-certificate", "Credit counseling certificate", "Your credit counseling certificate", ["credit counseling certificate", "certificate of counseling", "pre-filing course"], "You", C, ("ask", 1, "A case can't be filed without it, and it has to be from the last 180 days and for this court's district."), ["I1"], "Within the 180 days before filing.", "Each person filing.")
doc("tax-returns-2y", "Federal tax returns, last two years", "Your federal tax returns for the last two years", ["form 1040", "tax return", "1120", "1065"], "You", C, ("ask", 1, "The trustee asks for the latest return, and your income history is part of the filing."), ["I6"], "Before filing.", "Each debtor that files tax returns.")
doc("business-tax-or-none", "Business tax return or a note that there is none", "The business's own tax return, or a note that it files none", ["business tax return", "disregarded entity", "schedule c"], "You", C, ("ask", 2, "If the business has no return of its own, that has to be said in writing."), ["I6", "B2"], "Before filing.", "Only when a business files.")
doc("photo-id", "Photo ID", "Your driver's license or other photo ID", ["driver's license", "drivers license", "passport", "photo id"], "You", C, ("ask", 1, "The court requires proof of who you are."), ["I9"], "Before filing.", "Each person filing.")
doc("ssn-proof", "Proof of Social Security number", "Your Social Security card", ["social security card", "ssn card"], "You", C, ("ask", 1, "The number on the filing has to be exactly right."), ["I9"], "Before filing.", "Each person filing.")
doc("entity-formation", "Business formation papers and EIN letter", "The business's registration papers and EIN letter", ["articles of organization", "certificate of formation", "ein letter", "cp 575", "operating agreement"], "You", C, ("ask", 2, "The filing needs the business's exact name, number and owners."), ["B1"], "Before filing.", "Only when a business files.")
doc("entity-resolution", "Resolution or consent to file", "The signed paper that lets the business file", ["resolution to file", "consent minutes", "written consent", "authorization to file"], "Your attorney prepares it; you sign", CO, ("ask", 1, "A business can only file when its owners have agreed in writing."), ["B6"], "Before filing.", "Only when a business files.")
doc("entity-disclosures", "Business ownership disclosures", "Business ownership pages for the filing", ["list of equity security holders", "corporate ownership statement", "equity disclosure"], "Your attorney", CO, ("never",), ["B7"], "Filed with the petition.", "Only when a business files.")
doc("loan-and-security-docs", "Loan and security papers", "Loan papers for anything that has collateral", ["promissory note", "security agreement", "deed to secure debt", "mortgage", "ucc"], "You", C, ("ask", 2, "Your attorney needs to know what each loan is tied to."), ["I5a"], "Before filing.", "When any debt is secured.")
doc("creditor-statements", "Statements or letters for each debt", "A recent statement or letter for each debt", ["account statement", "collection letter", "demand letter", "billing statement"], "You", C, ("ask", 2, "Each debt needs something that shows who holds it now and how much it is."), ["I3a", "I4", "I10"], "Before filing.", "Always.")
doc("lease-current", "Current lease and later letters", "Your current lease and any letter from the landlord or agent", ["lease", "lease agreement", "notice to vacate", "demand for rent"], "You", C, ("ask", 2, "The filing has to show the current lease and who the landlord is now."), ["I7", "I4a"], "Before filing.", "When there is a lease or ongoing contract.")
doc("bank-statements-recent", "Latest bank statements", "Your latest statement for every bank account", ["bank statement", "checking statement", "savings statement"], "You", C, ("ask", 2, "Account balances are part of the filing."), ["P4"], "Before filing.", "Always.")
doc("business-balance-at-filing", "Business balance on the filing date", "The business account balance on the day of filing", ["account balance screenshot", "balance on petition date"], "You", C, ("ask", 1, "The court needs the business balance on the day the case starts."), ["B3"], "On the filing date (later).", "Only when a business files; asked again on the filing date.")
doc("ar-inventory-statement", "Money owed to the business and what it owns", "A list of money owed to the business and what it owns", ["accounts receivable", "inventory list", "equipment list"], "You", C, ("ask", 2, "What the business is owed and owns is part of its filing."), ["B4"], "Before filing.", "Only when a business files.")
doc("draft-petition", "Draft petition", "Your attorney's draft of the filing", ["draft petition", "voluntary petition draft", "skeleton petition"], "Your attorney", CO, ("never",), ["I11", "I14"], "Before signing.", "Always.")
doc("largest-unsecured-list", "List of largest unsecured creditors", "List of your largest unsecured creditors", ["list of creditors who have the 20 largest unsecured claims", "official form 104", "official form 204", "largest unsecured"], "Your attorney", CO, ("never",), ["I15"], "Filed with the petition.", "Chapter 11 and Subchapter V only.")
doc("signature-pages", "Signed signature pages", "Your signed signature pages", ["signature pages", "signed declaration", "wet ink signatures"], "You", C, ("ask", 1, "The case can't be filed until the pages are signed in ink. Please also mail the originals."), ["I12"], "Before filing.", "When a draft petition is ready.")
doc("permission-to-file", "Written permission to file", "Your written OK to file", ["authorization to file", "approval to file", "ok to file"], "You", C, ("ask", 1, "Your attorney files only after you read the last copy and say yes in writing."), ["I13"], "Just before filing.", "When the final version is ready.")
# First 30 days
doc("filed-petition", "Filed petition with case number", "The filed petition", ["voluntary petition", "petition for individuals filing for bankruptcy", "voluntary petition for non-individuals", "filed petition"], "The court", CR, ("never",), ["I11"], "On the filing date.", "Marks that the case is filed.")
doc("notice-of-case", "Notice of bankruptcy case", "The court's notice of your case and meeting date", ["notice of chapter 7 bankruptcy case", "notice of chapter 13 bankruptcy case", "notice of chapter 11 bankruptcy case", "notice of meeting of creditors", "341 notice"], "The court", CR, ("ifYouHaveIt", 2, "It has the meeting date you must attend."), ["P1"], "A few days after filing.", "After filing.")
doc("dip-account-proof", "Proof of debtor-in-possession accounts", "Proof of your new debtor-in-possession accounts", ["debtor in possession account", "dip account", "order authorizing continued use of bank accounts"], "You or your bank", TP, ("ask", 1, "In Chapter 11, some banks freeze accounts until they are changed, and the trustee needs proof."), ["P3"], "In the first days after filing.", "After filing. Chapter 11 and Subchapter V only.")
doc("account-list", "List of all bank accounts", "A list of every bank account in your name or the business's", ["list of bank accounts", "account list"], "You", C, ("ask", 1, "The trustee needs every account, including ones closed in the last 90 days."), ["P4"], "Before the initial interview.", "After filing.")
doc("bank-statements-90d", "Bank statements for 90 days before filing", "Bank statements for the 90 days before filing, with copies of checks", ["bank statements", "90 days statements", "cancelled checks"], "You or your bank", TP, ("ask", 1, "The trustee reviews every account for the 90 days before filing."), ["P4"], "Before the initial interview (later).", "After filing.")
doc("insurance-trustee-named", "Insurance pages naming the trustee", "Your insurance pages, with the trustee named", ["declarations page", "insurance card", "certificate of insurance", "additional insured"], "You or your insurer", TP, ("ask", 1, "In Chapter 11 the trustee must be named on each policy."), ["P5"], "Before the initial interview (later).", "After filing. Chapter 11 and Subchapter V only.")
doc("sec1116-financials", "Small business financial statements", "The business's balance sheet, profit and loss, cash flow and tax return, or a note that there are none", ["balance sheet", "profit and loss", "p&l", "cash flow statement", "budget", "statement of operations"], "You", C, ("ask", 1, "A small business in Chapter 11 must provide these, or say they don't exist."), ["B2", "P6"], "With the petition or soon after (later).", "Chapter 11 and Subchapter V, business only.")
doc("ust-attachments", "U.S. Trustee interview forms", "The U.S. Trustee forms to sign", ["attachment a", "attachment b worksheet", "section 1115 certification", "tax liability certification", "financial requirements checklist"], "Your attorney prepares them; you sign", CO, ("ask", 1, "The U.S. Trustee needs them before your interview."), ["P7"], "Before the initial interview (later).", "After filing. Chapter 11 and Subchapter V only.")
doc("officer-comp", "Owner pay and duties", "Your resume, duties and pay from the business", ["resume", "officer compensation", "insider compensation"], "You", C, ("ask", 2, "The trustee asks what the business pays its owner."), ["P8"], "Before the initial interview (later).", "After filing. Chapter 11 and Subchapter V, business only.")
doc("asset-inventory", "Room-by-room list of what you own", "A room-by-room list of what you own", ["asset spreadsheet", "inventory of personal property", "room by room inventory"], "You", C, ("ask", 1, "Each thing you own must be listed. Give what it would sell for at a yard sale, where it is, any debt on it, and who owns it: you, your spouse, or both. Include furniture, tools, phones and TVs, sports gear, guns, clothes and jewelry."), ["P9"], "Before the schedules are due (later).", "After filing. Each person filing.")
doc("asset-list-business", "Business asset list", "A list of what the business owns", ["business asset spreadsheet", "equipment list"], "You", C, ("ask", 1, "The business's things have to be listed with their value."), ["P9", "B4"], "Before the schedules are due (later).", "After filing. Business only.")
doc("income-expense-forms", "Household income and expenses", "Your household income and monthly expenses", ["income form", "expense form", "schedule i", "schedule j", "budget"], "You", C, ("ask", 1, "The filing shows what your household earns and spends each month."), ["P10"], "Before the schedules are due (later).", "After filing. Each person filing.")
doc("sofa-answers", "Statement of financial affairs answers", "Your answers to the financial history questions", ["sofa", "statement of financial affairs", "sofa questionnaire"], "You", C, ("ask", 1, "These ask about your pay each year, money you paid or gave away lately, and things you keep for someone else."), ["P11"], "Before the schedules are due (later).", "After filing. Each debtor.")
doc("tax-return-to-trustee", "Latest tax return for the trustee", "Your latest tax return, for the trustee", ["tax return"], "You", C, ("ask", 1, "The trustee must have it at least 7 days before the meeting."), ["P12"], "Seven days before the meeting of creditors (later).", "After filing. Chapter 7 and 13.")
doc("means-test-income", "Income for six months before filing", "Your income for the six months before filing", ["means test", "current monthly income", "form 122a", "form 122c"], "You", C, ("ask", 1, "The means test uses your last six months of income."), ["P13", "TR5"], "Before the schedules are due (later).", "After filing. Chapter 7 and 13, a person with mostly consumer debts.")
doc("schedules-filed", "Filed schedules and statement of financial affairs", "The filed schedules", ["schedule a/b", "schedule d", "schedule e/f", "schedules", "statement of financial affairs"], "The court", CR, ("never",), ["P14"], "Within 14 days of filing or the extended date (later).", "After filing.")
# Plan and case life
doc("plan", "Plan", "The plan", ["chapter 13 plan", "plan of reorganization", "subchapter v plan", "amended plan"], "Your attorney", CO, ("never",), ["PL1", "PL2"], "Chapter 13: 14 days after filing. Subchapter V: 90 days (later).", "Chapter 13, 11, Subchapter V and 12.")
doc("projections", "Income projections", "Income projections for the plan years", ["projections", "projected disposable income", "cash flow projections"], "You and your attorney", C, ("ask", 2, "The plan has to show what you expect to earn over its years."), ["PL2"], "Before the plan is due (later).", "Subchapter V and Chapter 11.")
doc("trustee-objection", "Objection to the plan", "An objection to the plan", ["objection to confirmation", "trustee objection", "creditor objection"], "The court", CR, ("never",), ["PL3"], "After the plan is filed (later).", "Chapter 13, 11 and Subchapter V.")
doc("confirmation-order", "Order confirming the plan", "The court's order approving the plan", ["order confirming plan", "confirmation order"], "The court", CR, ("never",), [], "After the confirmation hearing (later).", "Chapter 13, 11 and Subchapter V.")
doc("monthly-operating-report", "Monthly operating report", "The monthly operating report", ["monthly operating report", "mor", "official form 425c"], "You and your attorney", C, ("ask", 1, "Each month the court gets a short report on money in and money out."), ["CL1"], "Each month after filing (later).", "Chapter 11 and Subchapter V.")
doc("education-certificate", "Debtor education certificate", "Your second-course certificate", ["debtor education certificate", "financial management course", "personal financial management"], "You", C, ("ask", 1, "A person must take the second course before the debts are wiped out."), ["CL2"], "Before discharge (later).", "Chapter 7, 13 and an individual in Chapter 11.")
doc("discharge-order", "Discharge order", "The discharge order", ["discharge of debtor", "order of discharge"], "The court", CR, ("never",), [], "At the end of the case (later).", "All chapters.")

# ---------------------------------------------------------------- calculations
def calc(i, label, op, bindings=None, legacy=None, scope="case", unit=None):
    d = {"id": "calculation:" + i, "kind": "calculation", "label": label, "operator": op, "scope": scope}
    if bindings is not None:
        d.update({"state": "EXECUTABLE", "bindings": bindings,
                  "inputFields": [b["role"] for b in bindings]})
    else:
        d.update({"state": "DECLARATION_ONLY", "inputFields": [], "legacyInputs": legacy})
    if unit: d["unit"] = unit
    D.append(d)
f = lambda role, e, fld: {"role": role, "entityId": "entity:" + e, "fieldId": fld}
iv = lambda n, u: {"role": "interval", "literal": {"valueType": "QUANTITY", "value": str(n), "unit": u}}
calc("C1", "Age of the counseling certificate on the filing date", "DAYS_BETWEEN", [f("start", "counseling-certificate", "completedDate"), f("end", "case-filing", "petitionDate")], unit="days")
calc("C2", "Days until the earliest lawsuit or garnishment deadline", "DAYS_BETWEEN", legacy="start = study date; end = earliest lawsuit response deadline or garnishment answer deadline")
calc("C3", "Days between a lease or contract and the latest letter about it", "DAYS_BETWEEN", [f("start", "executory-contract", "contractDate"), f("end", "executory-contract", "latestLetterDate")], scope="contract", unit="days")
calc("C4", "Earliest date for the meeting of creditors", "ADD_INTERVAL", [f("date", "case-filing", "petitionDate"), iv(21, "days")], scope="filing")
calc("C5", "Latest date for the meeting of creditors (Chapter 7 and 11)", "ADD_INTERVAL", [f("date", "case-filing", "petitionDate"), iv(40, "days")], scope="filing")
calc("C5b", "Latest date for the meeting of creditors (Chapter 13)", "ADD_INTERVAL", [f("date", "case-filing", "petitionDate"), iv(50, "days")], scope="filing")
calc("C6", "Schedules and statement of financial affairs due", "ADD_INTERVAL", [f("date", "case-filing", "petitionDate"), iv(14, "days")], scope="filing")
calc("C7", "Chapter 13 plan due", "ADD_INTERVAL", [f("date", "case-filing", "petitionDate"), iv(14, "days")], scope="filing")
calc("C8", "First Chapter 13 payment due", "ADD_INTERVAL", [f("date", "case-filing", "petitionDate"), iv(30, "days")], scope="filing")
calc("C9", "Subchapter V status conference by", "ADD_INTERVAL", [f("date", "case-filing", "petitionDate"), iv(60, "days")], scope="filing")
calc("C10", "Subchapter V plan due", "ADD_INTERVAL", [f("date", "case-filing", "petitionDate"), iv(90, "days")], scope="filing")
calc("C11", "Chapter 7 statement of intention due", "ADD_INTERVAL", [f("date", "case-filing", "petitionDate"), iv(30, "days")], scope="filing")
calc("C12", "Total debt by debtor", "SUM_BY", [f("value", "claim", "balance"), f("group", "claim", "party")], unit="dollars")
calc("C13", "Total debt by purpose (business, personal, mixed)", "SUM_BY", [f("value", "claim", "balance"), f("group", "claim", "purpose")], unit="dollars")
calc("C14", "Equity in each property (value minus liens)", "DIFFERENCE", [f("minuend", "real-property", "value"), f("subtrahend", "real-property", "totalLienBalance")], scope="property", unit="dollars")
calc("C15", "Difference between the client's amount and the statement amount", "DIFFERENCE", [f("minuend", "claim", "clientListedBalance"), f("subtrahend", "claim", "statementBalance")], scope="claim", unit="dollars")
calc("C16", "Tax return to the trustee by (7 days before the meeting of creditors)", "ADD_INTERVAL", legacy="date = meeting of creditors date; interval = minus 7 days (negative intervals are not supported)")
calc("C17", "Days since the bank balance date", "DAYS_BETWEEN", legacy="start = latest bank statement or balance date; end = study date")

# ---------------------------------------------------------------- chains
D.append({"id": "chain:CH1", "kind": "chain", "label": "Debt to filing", "links": ["Source (statement, report line or letter)", "Client list row", "Current holder", "Debtor (party)", "Purpose", "Draft schedule row"]})
D.append({"id": "chain:CH2", "kind": "chain", "label": "Lawsuit to deadline", "links": ["Court paper", "Served date", "Response or answer deadline", "Planned or actual filing date"]})
D.append({"id": "chain:CH3", "kind": "chain", "label": "Account to trustee", "links": ["Account in a debtor's name", "Statements covering 90 days", "Debtor-in-possession account or court order", "Balance on the filing date"]})
D.append({"id": "chain:CH4", "kind": "chain", "label": "Thing owned to schedule", "links": ["Inventory row", "Owner (debtor, spouse, joint)", "Debtor's share", "Value at that share", "Schedule A/B row"]})

# ---------------------------------------------------------------- questions
def q(i, aud, text, cond=None, rationale=None):
    d = {"id": "question:" + i, "kind": "question", "label": i.split(":")[-1], "audience": aud, "text": text, "appliesWhen": RR}
    if cond: d["conditionDescription"] = cond
    if rationale: d["rationale"] = rationale
    D.append(d)
# Ask the person
q("Q1", "all", "Who is filing: you, your business, or both? Does anyone else own part of the business?", rationale="Sets the debtors and which checks apply (TR1, B1).")
q("Q2", "customer", "Do you want to keep the business running?", rationale="Gate TR2. Recorded as the person's statement.")
q("Q3", "customer", "Do you own a home? Whose names are on the title, about what is it worth, and what do you still owe on it?", rationale="Gate TR4.")
q("Q4", "customer", "Did any loan or card in your name pay for business costs, even partly?", rationale="Purpose on each debt (I5) and the business share (TR3b).")
q("Q5", "customer", "Have you filed bankruptcy before? When, and which kind?", rationale="Gate TR6.")
q("Q6", "customer", "Are you behind on your mortgage or car? Did anyone co-sign your debts, or did you guarantee a business loan?", rationale="Gate TR7.")
q("Q7", "customer", "Is anyone suing you, garnishing your pay, or freezing an account? When were you served?", rationale="Gate TR8; the forcing date.")
q("Q8", "customer", "Which banks do you and your business use, and where is your pay deposited?", rationale="Day-one account freeze risk (P3).")
q("Q9", "customer", "Will you be away or hard to reach in the next 60 days?", rationale="Deadline planning; meetings can usually be joined by phone.")
q("Q10", "customer", "Are there debts that may not be on your credit report: family, friends, medical, taxes, a co-signed loan?", rationale="Completes the debt list (I3).")
q("Q11", "professional", "Fee quote per case and target filing date, and the reason for that date", rationale="Gate TR9 and the order of the to-do list.")
q("Q12", "professional", "Which chapter was chosen for each debtor, and was Subchapter V elected?", rationale="Recorded by staff only. Until it is recorded, the customer sees no chapter (guideline no-chapter-before-recorded).")
# Standing questions
q("SQ1", "all", "Is there anyone else you might owe money to, even family or friends?", "A debt list exists")
q("SQ2", "all", "Who else signed for this debt, and are they also filing?", "A debt is joint or co-signed")
q("SQ3", "all", "Have you paid back any family member, friend or business partner in the past year?", "A debt was repaid or reduced in the past year")
q("SQ4", "all", "Have you sold, transferred or given away anything valuable in the past two years?", "Any property or vehicle appears in the documents")
q("SQ5", "all", "Which accounts are open today, and where does your income go now?", "A bank closed an account, or an account was recently closed")
q("SQ6", "all", "How likely is the variable part of your income this year?", "Income includes a bonus or commission")
q("SQ7", "all", "Which of your accounts are at this bank, and which one gets your pay?", "A bank in the file is known to the firm to freeze accounts when told of a filing")
q("SQ8", "all", "Which things are yours alone, which are your spouse's, and which are shared?", "A spouse who is not filing owns property with the debtor")
q("SQ9", "all", "Can you join the meetings by phone from where you will be?", "The debtor will travel during the case")
q("SQ10", "all", "Before moving money between your own accounts and the business's, or using your own money to pay business costs, ask your attorney first. Do you plan to do any of that?", "A business debtor is operating after filing")
q("SQ11", "professional", "Does another lawyer already handle this lawsuit?", "A lawsuit is in another state or court")
# Persona looking-for questions
CUSTOMER_L = [
    ("L1", "What do you need from me now, and by when?"),
    ("L2", "What do I need to sign or send back?"),
    ("L3", "What questions do you have about my debts and the things I own?"),
    ("L4", "What happens next, and is a meeting coming?"),
    ("L5", "What should I keep doing, or ask about first, while the case is open?"),
]
PRO_L = [
    ("L1", "What stage is this case in, and what is blocking the next step?"),
    ("L2", "What facts bear on each chapter gate for each debtor?"),
    ("L3", "Does every debt appear once, with its current holder, its debtor and its purpose?"),
    ("L4", "What is due and when, and has anything expired?"),
    ("L5", "Where do the client's list, the credit report and the documents disagree?"),
    ("L6", "Does the latest draft (petition, schedules or plan) agree with the records?"),
    ("L7", "What should the client be asked next, in what order?"),
]
for i, t in CUSTOMER_L: q("customer:" + i, "customer", t, rationale="Customer looking-for question. Answered from the current stage's objectives.")
for i, t in PRO_L: q("professional:" + i, "professional", t, rationale="Professional looking-for question. Answered from the current stage's objectives.")

# ---------------------------------------------------------------- reports
def sec(i, heading, blocks, tmpl, style=None, general=None, basis=None):
    s = {"id": "section:" + i, "heading": heading, "blocks": blocks, "templateDescription": tmpl}
    if style: s["paragraphStyle"] = style
    if general is not None: s["allowsGeneral"] = general
    if basis: s["judgmentBasis"] = basis
    return s
D.append({"id": "report:customer", "kind": "report", "label": "What we need from you now", "audience": "customer", "readingGrade": 7, "subjectNoun": "your case",
    "voice": "about an 8th-grade reading level; address the person as \"you\"; dates in words; amounts exactly as written; \"Your papers show\", \"These papers don't show\", \"Worth asking\"; no check ids, no citations, no verdict labels. Never name, compare or recommend a chapter unless staff have recorded the chapter. Never predict whether a debt will be wiped out.",
    "sections": [
        sec("the-short-answer", "The short version", [], "narrative. If no chapter is recorded for any debtor (question:Q12 unanswered), open with: your attorney is reviewing your situation, and to do that they need the items below; say nothing about chapters except note:N9. Otherwise say in plain words what stage the case is in: getting ready to file, just filed, building the plan, or carrying out the plan. Then, if any lawsuit, garnishment or meeting date is within 14 days, give that date first. Then how many items are left and the single most urgent one (L1, L4).", "plain", basis=["rankGroup:*", "calculation:C6", "calculation:C4"]),
        sec("documents-to-send", "Papers to send", ["gaps"], "Document requests for the current stage, most urgent first, each with its plain reason; never ask again for something already received (L1)."),
        sec("things-to-sign", "Things to sign", [], "narrative list of signature items still open: engagement letter, resolution, signature pages, U.S. Trustee forms, written OK to file; say to mail originals when the firm asked for it (L2).", "list"),
        sec("questions-for-you", "Questions for you", ["questions"], "Check questions and standing questions that apply now, at most ten, most urgent first (L3).", "numbered"),
        sec("dates-to-know", "Dates to know", ["computed", "timeline"], "Dates in words from the computed values that apply to this case and stage; say a court order can move them (L4, note:N8)."),
        sec("good-to-know", "Good to know", ["general_notes"], "General notes that apply now (L5).", general=True),
        sec("words-used", "Words used", ["terms"], "Terms that appear in these papers."),
        sec("short-forms", "Short forms", ["abbreviations"], "Abbreviations."),
    ]})
D.append({"id": "report:professional", "kind": "report", "label": "Case status: {client}", "audience": "professional", "readingGrade": 12, "subjectNoun": "the case",
    "voice": "dense; values as written; every row opens its source page; authority beside each check as 'see ...'; written so another member of the firm can take over from it; no predictions of outcome and no legal conclusions; the chapter facts section states facts and gate arithmetic only, never a recommendation.",
    "sections": [
        sec("bottom-line", "Bottom line", ["unanswered"], "narrative: the stage for each debtor, what blocks the next step, the earliest deadline with days remaining; then answer L1 to L7 in one sentence each.", "plain", basis=["rankGroup:*"]),
        sec("chapter-facts", "Chapter facts (staff only)", ["computed"], "Only before a chapter is recorded (question:Q12). For each debtor, gates TR1 to TR9 with their verdicts and the computed totals C12, C13, C14; mark the Subchapter V business share and exemptions as the professional's judgment unless an addendum supplies them. State facts only; never recommend a chapter (L2).", "list", basis=["check:TR3", "check:TR3a", "check:TR3b", "check:TR4", "calculation:C12", "calculation:C13", "calculation:C14"]),
        sec("next-actions", "Next actions", [], "narrative: up to five actions in order, each citing the item it resolves (L7).", "numbered", basis=["rankGroup:*"]),
        sec("deadlines", "Deadlines and expiries", ["computed", "timeline"], "Computed dates for each debtor's case and stage, with days remaining; the counseling certificate age (C1); flag district rules not included unless an addendum supplies them (L4)."),
        sec("reconcile", "Reconcile", ["chains", "conflicts"], "Chains CH1 to CH4 by debtor: on the report but not the list, on the list but unsupported, debt buyers and notice parties, amount differences (C15), owner shares (L3, L5)."),
        sec("checklist", "Checklist", ["checklist"], "Checks grouped by stage, not SHOWN first (L1)."),
        sec("outstanding-requests", "Outstanding requests", ["gaps"], "Document requests by holder, with age (L1)."),
        sec("client-questions", "Client questions", ["questions"], "All open check and standing questions (L7).", "numbered"),
        sec("draft-check", "Draft check", ["conflicts"], "When a draft petition, schedules or plan is in the file: where it disagrees with the records (L6)."),
        sec("coverage", "Coverage and caveats", ["documents"], "narrative: unreadable pages; district and state rules not included unless an addendum is applied; exemptions are the professional's judgment without an addendum; pack version."),
    ]})

# ---------------------------------------------------------------- personas
def obj(aud, i, desc, window, applies, qids, defs, docs, expected, sections, related=(), cond=None, depends=None):
    o = {"id": "objective:%s:%s" % (aud, i), "description": desc, "role": "INVESTIGATE", "window": "%s-%s" % (aud, window),
         "appliesWhen": applies, "questionIds": list(qids), "relatedQuestionIds": list(related),
         "definitionIds": list(defs), "evidence": {"documentIds": ["document:" + x for x in docs],
         "expected": {"kind": "CITED_OR_NOT_SHOWN", "statement": expected}},
         "reportSectionIds": ["section:" + s for s in sections],
         "limits": "No legal conclusion and no chapter recommendation. A missing record means these papers do not show it.",
         "authorityLabel": "FEDERAL_REFERENCE"}
    if cond: o["conditionDescription"] = cond
    if depends: o["dependsOn"] = depends
    return o
ck = lambda *ids: ["check:" + i for i in ids]
cq = lambda *ids: ["question:" + i for i in ids]
CUST_OBJ = [
    obj("customer", "triage-todo", "Tell the person what their attorney needs to review their situation, without any chapter analysis.", "triage-todo", RR,
        cq("customer:L1", "customer:L3"), ck("TR8", "I1"), ["intake-questionnaire-personal", "creditor-list-client", "credit-report", "pay-stubs-6mo", "lawsuit-papers", "home-value-evidence"],
        "List what is still needed and any court deadline from the person's own papers. Name no chapter.", ["the-short-answer", "documents-to-send", "questions-for-you"], cq("Q2", "Q3", "Q4", "Q5", "Q6", "Q7"),
        "Applies until staff record a chapter (question:Q12). The planner cannot read that answer, so this stays REVIEW_REQUIRED."),
    obj("customer", "prefiling-todo", "Tell the person what to send, sign and answer before filing.", "prefiling-todo", PREFILING,
        cq("customer:L1", "customer:L2", "customer:L3"), ck("I1", "I3", "I3a", "I5", "I6", "I8", "I9", "I12", "I13", "B1", "B6"),
        ["counseling-certificate", "tax-returns-2y", "photo-id", "ssn-proof", "signature-pages", "permission-to-file", "entity-resolution", "creditor-statements"],
        "Each open item with its plain reason, signatures listed separately.", ["documents-to-send", "things-to-sign", "questions-for-you"], cq("SQ1", "SQ2", "Q10")),
    obj("customer", "first30-todo", "Tell the person what is due in the first weeks after filing and when the meetings are.", "first30-todo", FILED,
        cq("customer:L1", "customer:L2", "customer:L4"), ck("P1", "P2", "P3", "P4", "P5", "P7", "P9", "P10", "P11", "P12") + ["calculation:C4", "calculation:C6"],
        ["notice-of-case", "account-list", "bank-statements-90d", "insurance-trustee-named", "ust-attachments", "asset-inventory", "income-expense-forms", "sofa-answers"],
        "Each open item with its date in words; meeting dates from the notice.", ["the-short-answer", "documents-to-send", "things-to-sign", "dates-to-know"], cq("SQ7", "SQ8", "SQ9", "SQ10")),
    obj("customer", "plan-and-after", "Tell the person what the plan stage and the years after it ask of them.", "plan-and-after", any_(PLAN, CASELIFE),
        cq("customer:L4", "customer:L5"), ck("PL1", "PL4", "CL1", "CL2") + ["calculation:C8", "calculation:C10"],
        ["plan", "confirmation-order", "monthly-operating-report", "education-certificate"],
        "What is due each month and before discharge.", ["dates-to-know", "good-to-know"]),
]
PRO_OBJ = [
    obj("professional", "triage-gates", "Lay out the facts for each chapter gate for each debtor, staff only.", "triage-gates", RR,
        cq("professional:L2"), ck("TR1", "TR2", "TR3", "TR3a", "TR3b", "TR4", "TR5", "TR6", "TR7", "TR8", "TR9") + ["calculation:C12", "calculation:C13", "calculation:C14"],
        ["intake-questionnaire-personal", "intake-questionnaire-business", "creditor-list-client", "credit-report", "home-value-evidence", "pay-stubs-6mo", "lawsuit-papers", "prior-bankruptcy-papers"],
        "Facts and arithmetic per gate, cited. No recommendation.", ["chapter-facts"], cq("Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "Q11"),
        "Applies until a chapter is recorded (question:Q12)."),
    obj("professional", "prefiling-reconcile", "Reconcile every debt across the client's list, the credit report and the statements, per debtor.", "prefiling-reconcile", PREFILING,
        cq("professional:L3", "professional:L5"), ck("I3", "I3a", "I3b", "I4", "I4a", "I5", "I5a", "I10") + ["chain:CH1", "calculation:C15"],
        ["creditor-list-client", "credit-report", "creditor-statements", "loan-and-security-docs", "lease-current"],
        "One row per obligation; two names for one obligation stay one row; two obligations to one creditor stay two rows.", ["reconcile"], cq("SQ1", "SQ2", "SQ3")),
    obj("professional", "prefiling-readiness", "Say whether each debtor's file is complete enough to file and what blocks it.", "prefiling-readiness", PREFILING,
        cq("professional:L1", "professional:L4", "professional:L6", "professional:L7"),
        ck("I1", "I2", "I6", "I7", "I8", "I9", "I11", "I12", "I13", "I14", "I15", "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8") + ["calculation:C1", "calculation:C3", "chain:CH2"],
        ["counseling-certificate", "tax-returns-2y", "business-tax-or-none", "photo-id", "ssn-proof", "entity-formation", "entity-resolution", "entity-disclosures", "draft-petition", "largest-unsecured-list", "signature-pages", "permission-to-file", "ar-inventory-statement", "business-balance-at-filing", "lawsuit-papers"],
        "Ready or not, the blocking items, and the earliest deadline with days remaining.", ["bottom-line", "next-actions", "deadlines", "checklist", "outstanding-requests", "draft-check"],
        depends=["objective:professional:prefiling-reconcile"]),
    obj("professional", "first30-accounts-packet", "Check the post-filing account, insurance and U.S. Trustee packet for each debtor.", "first30-packet", FILED,
        cq("professional:L1", "professional:L4"), ck("P1", "P3", "P4", "P5", "P6", "P7", "P8", "P12") + ["chain:CH3", "calculation:C4", "calculation:C5", "calculation:C5b"],
        ["notice-of-case", "dip-account-proof", "account-list", "bank-statements-90d", "insurance-trustee-named", "sec1116-financials", "ust-attachments", "officer-comp", "tax-return-to-trustee"],
        "Every account in the 90-day window covered; each Chapter 11 item present or named as missing.", ["bottom-line", "deadlines", "checklist", "outstanding-requests"]),
    obj("professional", "first30-schedules", "Check the schedules and statement of financial affairs inputs for each debtor.", "first30-schedules", FILED,
        cq("professional:L4", "professional:L6"), ck("P2", "P9", "P10", "P11", "P13", "P14") + ["chain:CH4", "calculation:C6"],
        ["asset-inventory", "asset-list-business", "income-expense-forms", "sofa-answers", "means-test-income", "schedules-filed"],
        "Inventory rows with owner and share; the spouse's own items excluded; income by year and source.", ["reconcile", "checklist", "draft-check"], cq("SQ8")),
    obj("professional", "plan-inputs", "Check the plan stage: deadlines, projections and objections.", "plan", PLAN,
        cq("professional:L1", "professional:L4", "professional:L6"), ck("PL1", "PL2", "PL3", "PL4", "PL5") + ["calculation:C7", "calculation:C8", "calculation:C9", "calculation:C10"],
        ["plan", "projections", "trustee-objection"], "Dates against the plan filing; each objection and its response.", ["bottom-line", "deadlines", "checklist"]),
    obj("professional", "case-life", "Track monthly reports and discharge requirements.", "case-life", CASELIFE,
        cq("professional:L1", "professional:L4"), ck("CL1", "CL2"), ["monthly-operating-report", "education-certificate", "confirmation-order", "discharge-order"],
        "Months with and without a report; the second course before discharge.", ["deadlines", "checklist", "outstanding-requests"]),
]
customer_qids = cq(*["customer:" + i for i, _ in CUSTOMER_L]) + cq("Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "Q8", "Q9", "Q10", "SQ1", "SQ2", "SQ3", "SQ4", "SQ5", "SQ6", "SQ7", "SQ8", "SQ9", "SQ10")
pro_qids = cq(*["professional:" + i for i, _ in PRO_L]) + cq("Q1", "Q11", "Q12", "SQ1", "SQ2", "SQ3", "SQ4", "SQ5", "SQ6", "SQ7", "SQ8", "SQ9", "SQ10", "SQ11")
D.append({"id": "persona:customer", "kind": "persona", "label": "The person filing, and the owner when a business files too", "audience": "customer",
    "context": "A person under money and time pressure, often facing a lawsuit or garnishment, working with a bankruptcy firm by email and phone between work. The work is to know what the firm needs now, what to sign, which questions to answer, and what dates are coming, at whatever stage the case is in.",
    "questionIds": customer_qids,
    "knows": "Their debts as they think of them, their income, their home, their business, and what letters and court papers they received.",
    "doesNotKnow": "Which papers count; why every debt and every account matters; what the firm already has; what is due when after filing; what a debtor-in-possession account or a meeting of creditors is.",
    "decisions": "What to gather first; how to answer questions about each debt and each thing owned; when to give written permission to file. Not which chapter to file: that is decided with their attorney.",
    "usefulWhen": "A short to-do list for the current stage; one plain reason per item; dates in words; signatures listed apart from papers; nothing they already sent asked again.",
    "leaveOut": "Statute citations; check ids; chapter names, comparisons or likelihoods before the firm records a chapter; predictions about which debts will be wiped out; legal conclusions.",
    "successTest": "The person finishes the current to-do list without emailing the firm to ask what an item means, and always knows what stage the case is in.",
    "objectives": CUST_OBJ,
    "voice": {
        "writerRole": "an experienced bankruptcy paralegal who has walked many families and small business owners through a case, writing a clear note to the client at the end of the day",
        "address": "the person as you, and the business by its name",
        "stance": "calm, practical and steady; on the person's side; honest about what is missing; never alarming and never judging how the debts came about",
        "order": ["what is done", "what is still needed and why", "what to sign", "the next date", "a calm next step"],
        "avoidWords": ["delinquent", "default", "insolvent", "fraud", "fraudulent", "concealment", "nondischargeable", "dismissal", "must", "failed", "failure", "red flag", "alarming", "illegal", "you should file", "chapter 7 is better", "chapter 13 is better"],
        "preferPhrases": ["we still need", "isn't in the papers you sent yet", "your attorney will go over", "a good thing to ask about", "please send", "you can ask the firm"],
        "reassurances": ["Many people find a debt or two they forgot, and it is fine to add it now.", "You don't need to know the rules to answer these questions.", "Your attorney will go over the choices with you before anything is filed.", "If a date is hard for you, tell the firm early and they will help."],
        "guidance": ["Keep every letter and court paper you get, and send a photo of it to the firm the same day.", "Before you move money between your accounts or pay an old debt, check with your attorney.", "Write down your questions as they come up and send them together.", "Never say a debt will or will not be wiped out. Say your attorney will go over it."],
        "recordPhrases": ["in the papers you sent", "in what you sent", "in these papers", "in the file", "not in the papers yet"],
        "examples": [
            {"before": "The credit report contains an account not present on the creditor list.", "after": "Your credit report shows a debt that isn't on your list yet. Do you still owe it?"},
            {"before": "Counseling certificate exceeds 180 days.", "after": "Your counseling certificate is more than six months old, so you'll need to take the course again before the case is filed."},
            {"before": "Schedules due P+14; extension granted to 12/11.", "after": "The court gave until December 11 for the full list of what you own and owe. Please send your lists by December 9 so the firm has time to prepare them."},
        ],
    }})
D.append({"id": "persona:professional", "kind": "persona", "label": "The attorney, associate or paralegal on the case", "audience": "professional",
    "context": "A bankruptcy professional with several cases at once, where a lawsuit or garnishment may drive the filing date and someone else may need to pick the case up at any time. The work is to know each debtor's stage, what blocks the next step, whether every debt and account is reconciled, what is due, and what to ask the client next.",
    "questionIds": pro_qids,
    "knows": "Bankruptcy law, local practice and the firm's own forms.",
    "doesNotKnow": "This client's file: what has arrived, what conflicts, what is still open, and which documents a colleague already asked for.",
    "decisions": "What to request; what to ask the client; which chapter to recommend (outside Hive); when the case is ready to file; when the schedules and plan are ready.",
    "usefulWhen": "Dense; every row opens its source page; outstanding items first; days remaining beside each date; per debtor; a summary a colleague could pick up cold.",
    "leaveOut": "Reassurance; basic explanations; predictions of outcome; chapter recommendations.",
    "successTest": "Another member of the firm can take over the case from this report alone, without reading the email history.",
    "objectives": PRO_OBJ,
    "voice": {
        "writerRole": "a senior bankruptcy associate writing a handoff memo to a colleague who is taking over the file tomorrow",
        "address": "the reader as a colleague; the client and each business by name",
        "stance": "precise and neutral; facts first; nothing stated that the file does not show",
        "order": ["stage and blockers", "deadlines", "reconciliation", "open requests", "next actions"],
        "avoidWords": ["should file", "best option", "will be discharged", "guaranteed", "obviously"],
        "preferPhrases": ["the file shows", "not in the file", "per the credit report", "client states", "see"],
        "reassurances": ["Every item below links to its page."],
        "examples": [{"before": "Client probably qualifies for Sub V.", "after": "Debt by purpose: business and personal totals are listed below; the half-or-more business share is for your judgment (TR3b)."}],
    }})

# ---------------------------------------------------------------- workflows (declared; not executed by Core yet)
def wf(i, label, steps):
    D.append({"id": "workflow:" + i, "kind": "workflow", "label": label, "steps": [{"id": s, "action": a, "requiresReview": r} for s, a, r in steps]})
wf("triage", "Review the situation (before a chapter is chosen)", [("ask-triage-questions", "ASK_QUESTION", False), ("request-triage-documents", "REQUEST_DOCUMENT", False), ("chapter-facts-section", "GENERATE_REPORT", True)])
wf("prefiling", "Get ready to file", [("request-prefiling-documents", "REQUEST_DOCUMENT", False), ("reconcile-questions", "ASK_QUESTION", False), ("draft-review", "FLAG_REVIEW", True), ("request-signatures", "REQUEST_DOCUMENT", True), ("permission-to-file", "ASK_QUESTION", True)])
wf("first-30", "First weeks after filing", [("request-first30-documents", "REQUEST_DOCUMENT", False), ("dip-accounts", "FLAG_REVIEW", True), ("schedules-review", "FLAG_REVIEW", True)])
wf("plan", "Plan", [("request-plan-inputs", "REQUEST_DOCUMENT", False), ("plan-review", "FLAG_REVIEW", True)])
wf("case-life", "After the plan", [("monthly-reports", "REQUEST_DOCUMENT", False), ("education-certificate", "REQUEST_DOCUMENT", False)])

# ---------------------------------------------------------------- terms
def term(i, meaning, abbr=None, exp=None, also=None, match=None, lab=None):
    d = {"id": "term:" + i, "kind": "term", "label": abbr or lab or i.replace("-", " "), "meaning": meaning}
    if abbr: d.update({"abbreviation": abbr, "expansion": exp})
    if also: d["alsoWritten"] = also
    if match: d["match"] = match
    D.append(d)
term("petition", "The papers that start a bankruptcy case.")
term("schedules", "The lists filed with the petition: what you own, what you owe, your income and your expenses.")
term("sofa", "Questions about your money in the last few years: pay, payments, gifts and lawsuits.", "SOFA", "Statement of Financial Affairs")
term("creditor", "Anyone you owe money to.")
term("notice-party", "Someone who is told about the case but is not owed money.")
term("debt-buyer", "A company that bought a debt from the original lender and now collects it.")
term("garnishment", "A court order that takes part of your pay or a bank account to pay a debt.")
term("levy", "A legal seizure of money or property to pay a debt.")
term("automatic-stay", "The pause on collection, lawsuits and garnishment that starts when a case is filed.", also=["the stay"])
term("discharge", "The court order that wipes out the debts the law allows to be wiped out.", also=["discharge"], lab="bankruptcy discharge")
term("exemption", "Property the law lets you keep. The amounts depend on your state.", also=["exemption", "exempt property"], lab="property exemption")
term("homestead", "The exemption for the home you live in.")
term("equity", "What a property is worth minus what is owed on it.")
term("trustee", "The person appointed to review the case for the court and the creditors.", also=["trustee"], lab="bankruptcy trustee")
term("ust", "The part of the Justice Department that watches over bankruptcy cases.", "UST", "United States Trustee", also=["US Trustee", "U.S. Trustee"])
term("idi", "A meeting with the U.S. Trustee early in a Chapter 11 case to go over the business and the papers.", "IDI", "Initial Debtor Interview")
term("meeting-of-creditors", "A meeting after filing where you answer questions under oath. It is often by phone.", "341", "Section 341 meeting of creditors", also=["341 meeting"])
term("subchapter-v", "A faster form of Chapter 11 for small businesses and people with business debts.", "Sub V", "Subchapter V of Chapter 11", also=["Subchapter V"])
term("dip", "The debtor running the business during Chapter 11, with special bank accounts.", "DIP", "Debtor in possession")
term("mor", "A short report each month on money in and money out during Chapter 11.", "MOR", "Monthly operating report")
term("cmi", "Your average monthly income over the six months before filing, used in the means test.", "CMI", "Current monthly income")
term("means-test", "A math test that sets your pay next to the usual pay where you live.")
term("credit-counseling", "A short approved course you take before filing.")
term("debtor-education", "A second short course you take before your debts are wiped out.")
term("secured-claim", "A debt tied to property, like a mortgage or car loan.")
term("unsecured-claim", "A debt not tied to property, like most credit cards.")
term("priority-claim", "A debt the law puts first, such as some taxes, support and unpaid wages.")
term("proof-of-claim", "A form a creditor files to say what it is owed.", also=["proof of claim", "claim"], lab="proof of claim form")
term("executory-contract", "A contract both sides still have to carry out, such as a lease.")
term("reaffirmation", "An agreement to keep paying a debt after the case.")
term("co-debtor-stay", "In Chapter 13, a pause that also protects someone who co-signed your consumer debt.")
term("personal-guarantee", "A promise to pay a business's debt yourself if the business does not.")
term("plan", "In Chapter 13 or 11, the written proposal for how debts are paid over time.", also=["plan", "Chapter 13 plan", "plan of reorganization"], lab="repayment plan")
term("confirmation", "The court's approval of the plan.", also=["confirmation", "confirmed plan"], lab="plan approval by the court")
term("best-interest-test", "A plan must give creditors at least what they would get if things were sold.")
term("disposable-income", "Income left after allowed living and business costs; plans are built from it.")
term("status-conference", "An early court meeting on how a Subchapter V case is going.")
term("jointly-administered", "Two related cases handled together by the court, like a person's case and their business's.")
term("heloc", "A loan or credit line backed by the equity in your home.", "HELOC", "Home equity line of credit")
term("ein", "The federal tax number for a business.", "EIN", "Employer Identification Number")
term("ssn", "The nine-digit number on your Social Security card.", "SSN", "Social Security number")
term("llc", "A form of business that can own things and owe debts in its own name.", "LLC", "Limited liability company")
term("pl", "A report of a business's income and costs over a period.", "P&L", "Profit and loss statement", match="word")

# ---------------------------------------------------------------- notes, guidelines, ranking, signals
def note(i, text, when="always"):
    D.append({"id": "note:" + i, "kind": "note", "label": i, "text": text, "showWhen": when})
note("N1", "List every debt you might owe, even ones you plan to keep paying. A debt left off the filing may not be wiped out.")
note("N2", "Listing a debt does not by itself stop you from paying it. Ask your attorney before you pay any old debt.")
note("N3", "The counseling certificate has to be from the 180 days before the filing date. If filing is delayed, you may need to take the course again.", "C1 present or check I1 not SHOWN")
note("N4", "The firm may ask for the business's bank balance again on the filing date itself.", "check B3 not SHOWN")
note("N5", "Keep every letter and court paper you get after filing, and send it to the firm.")
note("N6", "Some banks freeze accounts when they learn of a filing. Your attorney can tell you what to do about your accounts.", "question SQ7 applies")
note("N7", "Meetings in a bankruptcy case can usually be joined by phone or video.", "after filing")
note("N8", "Dates can change by court order. Your attorney will confirm each date with you.")
note("N9", "There are several kinds of bankruptcy. Your attorney will go over which one fits with you.", "no chapter recorded")
note("N10", "The most urgent items come first. Court dates in the next two weeks go first. Next come items that hold up the next step. Then come questions about your papers, and then the rest.")
def guide(i, text, scope):
    D.append({"id": "guideline:" + i, "kind": "guideline", "label": i, "text": text, "scope": scope})
guide("facts-only", "This pack says what to collect, check, compute and ask, and the order of the answer. It never supplies facts about the case.", "INVESTIGATION")
guide("verdicts", "Every check gets one verdict from cited facts only: SHOWN, PARTLY SHOWN, NOT SHOWN, CONFLICT, NOT APPLICABLE. NOT SHOWN means these papers don't show it, never that it didn't happen.", "INVESTIGATION")
guide("parties", "A case may have more than one debtor (a person and their business). Every debt, account and thing owned is assigned to a debtor; a spouse who is not filing is never a debtor, and their own property is not listed.", "INVESTIGATION")
guide("one-obligation", "One obligation that appears under two names (the original lender and a later buyer) is one record with both names. Two different obligations to the same creditor (a mortgage and a separate judgment) stay two records.", "INVESTIGATION")
guide("amounts", "Amounts, dates and names are given exactly as written, with the date each balance is as of.", "GENERAL")
guide("stage-from-record", "The stage comes from the papers: no filed petition means getting ready to file; a filed petition or notice of case means the case is filed; a plan or objection means the plan stage; a confirmation order or monthly reports mean the plan is being carried out. Each debtor's case can be at a different stage.", "INVESTIGATION")
guide("no-chapter-before-recorded", "Until staff record a chapter for a debtor, the customer report names no chapter, compares none and gives no likelihood. It says the attorney is reviewing the situation and lists what is needed.", "REPORTING")
guide("no-outcome", "No legal conclusions and no predictions in either report: never say a debt will or will not be discharged, that a case will be dismissed, or which chapter is best.", "REPORTING")
guide("addendum", "State exemptions, median incomes and district rules are not in this pack. Use them only when a professional's addendum supplies them, and label them as the professional's.", "GENERAL")
D.append({"id": "ranking:open-issues", "kind": "ranking", "label": "Open issues, most important first", "note": "note:N10", "openVerdicts": ["NOT_SHOWN", "PARTLY_SHOWN", "CONFLICT"], "defaultRank": 6, "groups": [
    {"id": "rankGroup:court-deadline", "label": "A court deadline is close", "rank": 1, "checks": ck("TR8", "I2", "P1", "P2", "PL1", "PL4", "PL5")},
    {"id": "rankGroup:cannot-file", "label": "The case can't be filed yet", "rank": 2, "checks": ck("I1", "I9", "I12", "I13", "B6", "B7")},
    {"id": "rankGroup:accounts-trustee", "label": "Accounts and trustee items after filing", "rank": 3, "checks": ck("P3", "P4", "P5", "P6", "P7", "P12", "CL1")},
    {"id": "rankGroup:debt-reconcile", "label": "Debts don't line up yet", "rank": 4, "checks": ck("I3", "I3a", "I4", "I4a", "I5", "I5a", "I10", "I11", "I15")},
    {"id": "rankGroup:disclosure", "label": "Things owned, income and history", "rank": 5, "checks": ck("P8", "P9", "P10", "P11", "P13", "I6", "I8", "I14", "B1", "B2", "B3", "B4", "B5", "B8")},
]})
D.append({"id": "signal:urgent-collection", "kind": "signal", "label": "The person mentions an active collection action", "words": ["garnish", "garnishment", "levy", "foreclosure", "sheriff", "frozen", "froze", "served", "judgment", "summary judgment", "repossess"], "when": {"check": "check:TR8", "verdictNot": ["SHOWN", "NOT_APPLICABLE"]}})
D.append({"id": "signal:travel", "kind": "signal", "label": "The person will be away during the case", "words": ["travel", "traveling", "out of the country", "abroad", "india", "vacation", "away"]})

# ---------------------------------------------------------------- source file
source = {
    "schema": "hive.domain-pack-source/1",
    "identity": {"packId": "bankruptcy-us-federal", "version": "0.1.0", "title": "Bankruptcy case (US federal, all chapters)",
                 "description": "Edition 0.1.0. One pack for Chapters 7, 13, 11 (including Subchapter V) and 12 at every stage. The stage comes from the papers in the hive. Built from the R-001 email record. Draft, not published."},
    "ownership": {"scope": "PLATFORM", "ownerId": "hiveforyou", "authoredBy": "bankruptcy-pack-v2-design"},
    "applicability": {"jurisdiction": "US-FEDERAL", "verification": "UNVERIFIED",
        "intentHints": ["bankruptcy", "chapter 7", "chapter 13", "chapter 11", "subchapter v", "sub v", "petition", "creditors", "garnishment", "means test", "341", "debtor in possession"],
        "documentHints": ["voluntary petition", "schedules", "statement of financial affairs", "credit counseling certificate", "certificate of counseling", "credit report", "notice of bankruptcy case", "chapter 13 plan", "monthly operating report", "list of creditors", "debtor questionnaire", "proof of claim", "trustee", "debtor", "creditor", "past due", "collection"]},
    "definitions": D,
    "changes": [],
    "review": {"status": "DRAFT"},
}
json.dump(source, open(os.path.join(OUT, "bankruptcy-domain-pack-source.v0.1.0.json"), "w"), indent=2, ensure_ascii=False)

# ---------------------------------------------------------------- companions (IEP 0.6.3 schemas)
import re
def auth_id(cite):
    return "AUTH-" + re.sub(r"[^A-Za-z0-9]+", "-", cite).strip("-").upper()[:90]
related = {}
for d in D:
    a = d.get("authority")
    if a: related.setdefault(a["citation"], []).append(d["id"])
def atype(cite, kind):
    if kind == "PROFESSIONAL_PRACTICE": return "PROFESSIONAL_PRACTICE"
    if kind == "OBSERVATION": return "OBSERVATION"
    if cite.startswith("Fed. R. Bankr"): return "FEDERAL_RULE"
    if cite.startswith("Official Form"): return "OFFICIAL_FORM"
    if cite.startswith("U.S. Trustee"): return "AGENCY_GUIDANCE"
    return "FEDERAL_STATUTE"
records = []
for cite, row in sorted(AUTH.items()):
    t = atype(cite, row["kind"])
    checked = "Bankruptcy Threshold Adjustment Act" in cite
    records.append({"authorityId": auth_id(cite), "authorityType": t,
        "evidenceStrength": "PRIMARY_AUTHORITY" if t in ("FEDERAL_STATUTE", "FEDERAL_RULE", "OFFICIAL_FORM") else "SECONDARY_OR_PRACTICE",
        "title": cite, "citation": cite, "humanReview": "NOT_REVIEWED",
        "verificationStatus": "CHECKED_SECONDARY_2026-12-08" if checked else "UNVERIFIED",
        "interpretation": {"establishes": "The requirement or practice the related checks describe, as cited.", "doesNotEstablish": "Any outcome for this case, any state or district rule, or that the case complies."},
        "limitations": ["Not checked against primary text by a human reviewer.", "State and district rules not included."],
        "relatedDefinitionIds": related[cite]})
structural = {d["id"]: "STRUCTURAL - persona/report/intake definition; makes no domain claim." for d in D if d["kind"] in ("persona", "report", "question", "workflow")}
reg = {"schema": "hive.domain-authority-register/1 (PROPOSED)", "status": "DRAFT - bankruptcy-us-federal 0.1.0. Not human-reviewed. Not published.",
       "verificationMethod": "Citations recorded from the R-001 email record and the design doc on 2026-12-08. Debt limits checked against the U.S. Trustee Program Subchapter V page (updated 2026-11-12) and law-firm alerts. Not professional legal review.",
       "authorities": records,
       "definitionAuthorityMap": {defid: [auth_id(c)] for c, ids in related.items() for defid in ids},
       "structuralDefinitions": structural,
       "notes": ["Every definition authority is REFERENCE, PROFESSIONAL_PRACTICE or OBSERVATION until a named reviewer checks it; only then may a later edition upgrade rows to REGULATION."]}
json.dump(reg, open(os.path.join(OUT, "bankruptcy-domain-authority-register.json"), "w"), indent=2)

json.dump({"schema": "hive.domain-state-overlay-spec/1", "version": "1.0.0", "status": "DRAFT", "dp1Supported": False,
  "note": "State and district numbers are not stored. A professional supplies them in their own addendum (PRO or FIRM edition).",
  "overlays": [
    {"id": "stateOverlay:exemption-scheme", "authorityIds": [], "statement": "A state may opt out of the federal exemptions; the debtor then uses the state's exemptions (11 U.S.C. 522(b)(2)).", "storedThreshold": None, "partialAuthorityIds": []},
    {"id": "stateOverlay:homestead", "authorityIds": [], "statement": "Homestead amount and how it applies to a residence co-owned with a spouse who is not filing.", "storedThreshold": None, "partialAuthorityIds": []},
    {"id": "stateOverlay:wildcard-and-personal", "authorityIds": [], "statement": "Personal property and wildcard exemption amounts.", "storedThreshold": None, "partialAuthorityIds": []},
    {"id": "stateOverlay:median-income", "authorityIds": [], "statement": "State median family income by household size for the means test (published by the U.S. Trustee Program).", "storedThreshold": None, "partialAuthorityIds": []},
    {"id": "stateOverlay:district-local-rules", "authorityIds": [], "statement": "District local rules: deadlines, forms, approved counseling providers, meeting formats.", "storedThreshold": None, "partialAuthorityIds": []},
    {"id": "stateOverlay:garnishment-procedure", "authorityIds": [], "statement": "State garnishment answer deadlines and procedure.", "storedThreshold": None, "partialAuthorityIds": []}]},
  open(os.path.join(OUT, "bankruptcy-domain-state-overlays.v1.json"), "w"), indent=2)

json.dump({"schema": "hive.domain-unsupported-operator-spec/1", "version": "1.0.0", "status": "DRAFT", "dp1Supported": False, "operators": [
    {"id": "DIVIDE", "status": "UNSUPPORTED", "source": "Subchapter V needs at least half of debt from business activity (check:TR3b). C13 gives totals by purpose; the professional judges the share.", "dp1Predicate": False},
    {"id": "MULTIPLY", "status": "UNSUPPORTED", "source": "Debtor's share of jointly owned property (check:TR4, check:P9, calculation:C14). Equity is whole-property; the share is applied by hand.", "dp1Predicate": False},
    {"id": "NEGATIVE_INTERVAL", "status": "UNSUPPORTED", "source": "Tax return due 7 days before the meeting of creditors (calculation:C16, check:P12). Stated in words.", "dp1Predicate": False},
    {"id": "STUDY_DATE_BINDING", "status": "UNSUPPORTED", "source": "Day counts from the study date (calculation:C2, calculation:C17), as IEP C10.", "dp1Predicate": False},
    {"id": "CHAINED_CALCULATION", "status": "UNSUPPORTED", "source": "Equity minus the state exemption (check:TR4). A professional's addendum compares C14 with a literal amount tagged with its state.", "dp1Predicate": False}]},
  open(os.path.join(OUT, "bankruptcy-domain-unsupported-operators.v1.json"), "w"), indent=2)

def pattern(i, title, ents, fields, rels, ctx, real, expl, q):
    return {"id": "conflictPattern:" + i, "title": title, "entities": ents, "fields": fields, "requiredComparableContext": ctx,
            "relationshipRequirements": rels, "temporalRules": "Compare values as of the same date.", "genuineContradictionWhen": real,
            "possibleExplanations": expl, "reviewQuestion": q, "authorityIds": [],
            "evidenceRequirement": "Both sides cited as verified facts with source refs; contradiction is never established from one side plus absence."}
json.dump({"schema": "hive.domain-conflict-pattern-spec/1", "version": "1.0.0", "status": "DRAFT", "dp1Supported": False,
  "note": "Six conflict patterns from the R-001 record. They are not DP-1 definitions and are not evaluated.", "patterns": [
    pattern("CP-LIST-VS-STATEMENT", "Client's amount differs from the statement", ["entity:claim"], ["clientListedBalance", "statementBalance", "balanceAsOf"], [], "Same obligation and same as-of date.", "Same obligation, same as-of date, different amounts.", ["Different as-of dates", "Interest and fees added", "Payment since the statement"], "Your list and the statement show different amounts for this debt. Which is current?"),
    pattern("CP-TWO-NAMES-ONE-DEBT", "One debt under two creditor names", ["entity:claim", "entity:creditor-party"], ["creditorName", "originalCreditor", "accountLast4"], ["relationship:claim-held-by"], "Same account number or a sold-to line.", "Not a conflict: one record with both names (guideline one-obligation).", ["Debt sold to a buyer", "Collector acting for the lender"], "This debt now seems to belong to a collection company. Have you had letters from them?"),
    pattern("CP-ONE-CREDITOR-TWO-DEBTS", "Two different debts to the same creditor", ["entity:claim"], ["accountLast4", "collateral"], [], "Different accounts or collateral.", "Not a conflict: two records (a mortgage and a separate judgment).", ["Separate loans", "Judgment on a different account"], "Do you owe this creditor on more than one account?"),
    pattern("CP-PARTY", "Debt assigned to different debtors in different sources", ["entity:claim", "entity:debtor"], ["party"], ["relationship:claim-owed-by-debtor"], "Same obligation.", "The list says the person and the statement is addressed to the business, or the other way round.", ["Personal guarantee", "Card in the person's name used for the business"], "Is this debt in your name, your business's name, or both?"),
    pattern("CP-LEASE-HOLDER", "Lease names one landlord, later letters another", ["entity:executory-contract"], ["counterparty", "currentHolder", "latestLetterDate"], [], "Same premises.", "A later letter from a different party demands payment under the same lease.", ["Agent or realtor acting for the landlord", "Property sold"], "Is this still the current lease, and who is the landlord now?"),
    pattern("CP-DRAFT-VS-RECORDS", "Draft petition or schedules differ from the records", ["entity:claim", "entity:debtor"], ["balance", "disputed", "displayName"], [], "Draft dated after the record.", "A name, number, amount or disputed mark in the draft differs from a cited record.", ["Updated after the draft", "Typing error"], "The draft and your papers differ here. Which is right?")]},
  open(os.path.join(OUT, "bankruptcy-domain-conflict-patterns.v1.json"), "w"), indent=2)

json.dump({"schema": "hive.domain-fact-class-spec/1", "version": "1.0.0", "status": "DRAFT", "dp1Supported": False,
  "classes": ["DOCUMENTED_STATEMENT", "PROCEDURAL_EVENT", "PERSON_STATEMENT", "MEASURED_VALUE", "COURT_ORDER", "PLAN_PROVISION"]},
  open(os.path.join(OUT, "bankruptcy-domain-fact-classes.v1.json"), "w"), indent=2)

ents = [d for d in D if d["kind"] == "entity"]; rels = [d for d in D if d["kind"] == "relationship"]; chains = [d for d in D if d["kind"] == "chain"]
docs = [d for d in D if d["kind"] == "document"]
json.dump({"schema": "hive.domain-ontology-spec/1 (PROPOSED)", "status": "DRAFT", "packRef": {"packId": "bankruptcy-us-federal", "version": "0.1.0"},
  "factClasses": ["DOCUMENTED_STATEMENT", "PROCEDURAL_EVENT", "PERSON_STATEMENT", "MEASURED_VALUE", "COURT_ORDER", "PLAN_PROVISION"],
  "entities": [{"id": e["id"], "label": e["label"], "fields": e["fields"]} for e in ents],
  "relationships": [{"id": r["id"], "label": r["label"], "fromEntityId": r["fromEntityId"], "toEntityId": r["toEntityId"], "evidenceRequired": True} for r in rels],
  "chains": [{"id": c["id"], "label": c["label"], "links": c["links"]} for c in chains],
  "documents": [{"id": d["id"], "name": d["label"], "aliases": d["aliases"], "typicalHolder": d["holderType"] + " (" + d["holder"] + ")", "timing": d["timingDescription"], "applicability": d["applicabilityDescription"]} for d in docs],
  "subjects": "One or more debtors per hive (a person and their business), plus an optional spouse who is not filing and is never a debtor."},
  open(os.path.join(OUT, "bankruptcy-domain-ontology-spec.json"), "w"), indent=2)

QS = ["entities", "documents", "relationships", "legalResearched", "calculations", "conflicts", "questions", "reports"]
cov = [("Triage (before a chapter is chosen)", "YES"), ("Pre-filing (Chapter 7)", "YES"), ("Pre-filing (Chapter 13)", "YES"),
       ("Pre-filing (Chapter 11 and Subchapter V)", "YES"), ("First 30 days (Chapter 7 and 13)", "YES"), ("First 30 days (Chapter 11 and Subchapter V)", "YES"),
       ("Plan (Chapter 13)", "PARTIAL"), ("Plan (Subchapter V and Chapter 11)", "PARTIAL"), ("Case life and discharge", "PARTIAL"),
       ("Chapter 12", "PARTIAL"), ("Adversary proceedings, claim objections, relief from stay", "DEFERRED")]
json.dump({"schema": "hive.domain-workflow-coverage-spec/1", "version": "1.0.0", "status": "DRAFT", "dp1Supported": False, "questions": QS,
  "rows": [{"workflow": w_, "answers": {q_: a for q_ in QS}, "note": "PARTIAL: checks and dates present; no plan-feasibility arithmetic." if a == "PARTIAL" else ""} for w_, a in cov]},
  open(os.path.join(OUT, "bankruptcy-domain-workflow-coverage.v1.json"), "w"), indent=2)

kinds = {}
for d in D: kinds[d["kind"]] = kinds.get(d["kind"], 0) + 1
print(json.dumps(kinds), len(D), "definitions;", len(AUTH), "citations")

# ---------------------------------------------------------------- markdown workflow pack (bankruptcy-intake v2)
# Same source as the JSON. Hive Core's New-client checklist, practice areas and assistant read this file.
byid = {d["id"]: d for d in D}
POST = {"filed-petition", "notice-of-case", "dip-account-proof", "account-list", "bank-statements-90d", "insurance-trustee-named",
        "sec1116-financials", "ust-attachments", "officer-comp", "asset-inventory", "asset-list-business", "income-expense-forms",
        "sofa-answers", "tax-return-to-trustee", "means-test-income", "schedules-filed", "plan", "projections", "trustee-objection",
        "confirmation-order", "monthly-operating-report", "education-certificate", "discharge-order", "business-balance-at-filing"}
def cellx(s): return str(s).replace("|", "/").replace("\n", " ")
def short(i): return i.split(":", 1)[1]
L = []
w = L.append
w("---"); w("pack: bankruptcy-intake"); w("version: 2"); w("title: Bankruptcy case (all chapters, every stage)")
w("description: Use when a bankruptcy firm and its client work a case together, for a person, their business, or both, in Chapter 7, 13, 11 or Subchapter V, from the first review through filing, the first weeks after filing, the plan and discharge.")
w("matches:"); w("  intent: [bankruptcy, chapter 7, chapter 13, chapter 11, subchapter v, sub v, petition, creditors, garnishment, means test, 341, debtor in possession, intake, file bankruptcy]")
w("  documents: [voluntary petition, schedules, statement of financial affairs, credit counseling certificate, credit report, notice of bankruptcy case, chapter 13 plan, monthly operating report, list of creditors, garnishment, summons]")
w("jurisdiction: US federal (11 U.S.C.; Federal Rules of Bankruptcy Procedure); state exemptions, median income and district local rules are not included and come from the professional's own addendum")
w("verified: 2026-12-08 - debt limits for Chapter 13 and Subchapter V checked against the U.S. Trustee Program page (updated 2026-11-12) and law-firm alerts. Every other authority cell is a reference to verify against primary text before review.")
w("status: generated by docs/packs/bankruptcy-us-federal-gen.py, same source as packs/drafts/bankruptcy-us-federal/v0.1.0; informational, not legal advice")
w("---"); w("")
w("<!-- Pack format 2, generated by packs/drafts/bankruptcy-us-federal/v0.1.0/tools/gen.py. Do not edit by hand: edit the generator and regenerate both files. -->"); w("")
w("## Rules")
for g in [d for d in D if d["kind"] == "guideline"]: w("- " + g["text"])
w("")
w("## Personas"); w("Two readers use the same Study. Each report is written for one of them."); w("In table cells, items are separated by \";\". \"Looking for\" items are the questions the report must answer, in order."); w("")
for p in [byid["persona:customer"], byid["persona:professional"]]:
    w("### " + ("Customer" if p["audience"] == "customer" else "Professional"))
    w("| Field | Content |"); w("|---|---|")
    looking = [byid[x] for x in p["questionIds"] if ":L" in x]
    rows = [("Who", p["label"]), ("Situation", p["context"]), ("Knows", p["knows"]), ("Does not know", p["doesNotKnow"]),
            ("Looking for", "; ".join("%s %s" % (x["label"], x["text"]) for x in looking)), ("Decisions", p["decisions"]),
            ("Useful when", p["usefulWhen"]), ("Leave out", p["leaveOut"]), ("Success test", p["successTest"])]
    for k, v in rows: w("| %s | %s |" % (k, cellx(v)))
    w("")
w("## Ask the person"); w("Answers are recorded as the person's statements, never as document facts.")
w("| Id | Audience | Question | Why it changes the report |"); w("|---|---|---|---|")
for x in D:
    if x["kind"] == "question" and short(x["id"]).startswith("Q"):
        w("| %s | %s | %s | %s |" % (x["label"], x["audience"], cellx(x["text"]), cellx(x.get("rationale", ""))))
w("")
w("## Checks"); w("Evidence = what must be cited for SHOWN. Question = client wording when the verdict is not SHOWN; \"-\" means no question.")
groups = [("Chapter facts (staff only, before a chapter is chosen)", "TR"), ("Getting ready to file", "I"), ("Business filer", "B"), ("First weeks after filing", "P"), ("Plan", "PL"), ("After the plan", "CL")]
for title, pre in groups:
    w(""); w("### " + title); w("| Id | Check | Evidence | Authority | Question |"); w("|---|---|---|---|---|")
    for x in D:
        if x["kind"] != "check": continue
        cid = short(x["id"])
        stem = cid.rstrip("ab")
        p2 = "PL" if stem.startswith("PL") else "CL" if stem.startswith("CL") else "TR" if stem.startswith("TR") else stem[0]
        if p2 != pre: continue
        w("| %s | %s | %s | %s | %s |" % (cid, cellx(x["label"]), cellx(x["evidenceDescription"]), cellx(x.get("authority", {}).get("citation", "")), cellx(x.get("question", "-"))))
w("")
w("## Standing questions"); w("Worth asking whenever the condition holds, even if every check is SHOWN.")
w("| Id | Audience | Ask when | Question |"); w("|---|---|---|---|")
for x in D:
    if x["kind"] == "question" and short(x["id"]).startswith("SQ"):
        w("| %s | %s | %s | %s |" % (x["label"], x["audience"], cellx(x.get("conditionDescription", "")), cellx(x["text"])))
w("")
w("## Chains"); w("Build one row per starting item; a missing link is a finding."); w("| Id | Label | Links, in order |"); w("|---|---|---|")
for x in D:
    if x["kind"] == "chain": w("| %s | %s | %s |" % (short(x["id"]), x["label"], "; ".join(x["links"])))
w("")
w("## Computed values"); w("Code does the arithmetic from cited values. Ops: DAYS_BETWEEN(start, end), DIFFERENCE(a, b), SUM_BY(value, group), ADD_INTERVAL(date, interval).")
w("| Id | Label | Op | Inputs | Per |"); w("|---|---|---|---|---|")
for x in D:
    if x["kind"] != "calculation": continue
    if x["state"] == "EXECUTABLE":
        parts = []
        for b in x["bindings"]:
            if "literal" in b: parts.append("interval = %s %s" % (b["literal"]["value"], b["literal"]["unit"]))
            else: parts.append("%s = %s %s" % ({"minuend": "a", "subtrahend": "b"}.get(b["role"], b["role"]), b["entityId"].split(":")[1].replace("-", " "), b["fieldId"]))
        inputs = "; ".join(parts)
    else:
        inputs = x["legacyInputs"]
    w("| %s | %s | %s | %s | %s |" % (short(x["id"]), cellx(x["label"]), x["operator"], cellx(inputs), x.get("scope", "case")))
w("")
w("## Documents usually needed"); w("Rows marked (later) are not on the starting checklist; they appear as missing papers when the case reaches that stage.")
w("| Document | Holder | When | Applies when | Settles |"); w("|---|---|---|---|---|")
for x in D:
    if x["kind"] != "document": continue
    did = short(x["id"])
    never = x.get("customerRequest", {}).get("mode") == "never"
    when = x["timingDescription"].replace(" (later)", "")
    if did in POST or never: when = when.rstrip(".") + " (later)"
    w("| %s | %s (%s) | %s | %s | %s |" % (cellx(x["label"]), x["holderType"], cellx(x["holder"]), cellx(when), cellx(x["applicabilityDescription"]), ", ".join(short(s) for s in x["settlesCheckIds"])))
w("")
w("## Terms"); w("| Term | Plain meaning |"); w("|---|---|")
for x in D:
    if x["kind"] == "term":
        name = x["label"] if not x.get("abbreviation") else "%s (%s)" % (x["expansion"], x["abbreviation"])
        w("| %s | %s |" % (cellx(name), cellx(x["meaning"])))
w("")
w("## General notes"); w("Shown as written under \"In general\"; never proof about this case."); w("| Id | Show when | Text |"); w("|---|---|---|")
for x in D:
    if x["kind"] == "note": w("| %s | %s | %s |" % (x["label"], cellx(x["showWhen"]), cellx(x["text"])))
w("")
for rid, title in [("report:customer", "Customer report"), ("report:professional", "Professional report")]:
    r = byid[rid]
    w("## " + title); w("Title: " + r["label"]); w("| Order | Section | Built from |"); w("|---|---|---|")
    for n, s in enumerate(r["sections"], 1):
        built = "narrative: " + s["templateDescription"]
        for b in s["blocks"]: built += "; block " + b
        w("| %d | %s | %s |" % (n, cellx(s["heading"]), cellx(built)))
    w("Voice: " + r["voice"]); w("")
w("## Sources")
for a in sorted(AUTH): w("- " + a)
open(os.path.join(OUT, "HiveForYou-Pack-bankruptcy-intake.md"), "w").write("\n".join(L) + "\n")
print("markdown lines", len(L))
