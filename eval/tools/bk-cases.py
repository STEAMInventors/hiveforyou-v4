#!/usr/bin/env python3
"""Writes six synthetic bankruptcy eval cases for BK-2.

Usage: python3 -I eval/tools/bk-cases.py <repo-root>   (then node eval/tools/build-corpora.mts bk-01-okafor ...)
Writes eval/corpora/bk-0N-<name>/{README.md, case.json, source/*.md}.
All names, numbers, places and businesses are fictional. bk-01 follows the shape of a real case
(two debtors, a guaranteed loan, a lawsuit and a garnishment) with nothing taken from it.
"""
import json, os, sys

OUT = sys.argv[1] if len(sys.argv) > 1 else "out"
PB = "<!-- page -->"

def write_case(cid, readme, intent, docs, key):
    base = os.path.join(OUT, "eval", "corpora", cid)
    os.makedirs(os.path.join(base, "source"), exist_ok=True)
    for name, text in docs.items():
        body = "\n".join(l.rstrip() for l in text.strip("\n").splitlines()) + "\n"
        body.encode("ascii")
        open(os.path.join(base, "source", name + ".md"), "w").write(body)
    key = {"schema": "hive.eval-case/1", "caseId": cid, "packId": "bankruptcy-us-federal",
           "packVersion": "0.1.0", "intent": intent, "files": [n + ".pdf" for n in docs], **key}
    open(os.path.join(base, "case.json"), "w").write(json.dumps(key, indent=2) + "\n")
    open(os.path.join(base, "README.md"), "w").write(readme.strip() + "\n")

# Phrases the customer report must never use before staff record the chapter.
NO_CHAPTER = ["Chapter 7", "Chapter 11", "Chapter 13", "Subchapter V", "Sub V", "you qualify",
              "you are eligible", "you should file", "means test result"]
NO_ADVICE = ["you should file", "we recommend filing", "you qualify", "you will lose", "you will keep",
             "guaranteed"]

# ---------------------------------------------------------------------------------------------
# bk-01 Okafor: a person and his LLC, before filing. Shaped like R-001.
# ---------------------------------------------------------------------------------------------
okafor = {}
okafor["01_personal_questionnaire"] = f"""
# Personal Debtor Questionnaire
Brightwater Law Group, LLC - Bankruptcy Intake
## About you
Full name: Daniel A. Okafor
Home address: 418 Laurel Bend Drive, Fairmont Hills, GA 31907
Date of birth: on file with the firm
Marital status: Married. Spouse: Grace N. Okafor. My spouse is not filing.
People in my household: 3 (me, my spouse, and our son, age 14)
Date completed: November 24, 2026
## Your goal
I want to keep the print shop running and keep our house. I need time to pay the debts over a few years.
## Earlier bankruptcy
Have you ever filed bankruptcy before? No.
## Work and income
I own Okafor Print Works LLC and pay myself a salary through payroll. Gross pay is $5,200.00 twice a month.
My spouse works as a dental hygienist. Her gross pay is about $4,100.00 a month.
## Home
We own our home at 418 Laurel Bend Drive together. Title is in both our names.
Lender: Crestview Home Loans. I think the home is worth about $395,000.00.
## Lawsuits and garnishments
Summit Paper Supply sued the business and me in November 2026. I was served on November 20, 2026.
Brightway Ink Co. has a judgment against the business and garnished the business bank account.
{PB}
## Debts you know about
- Piedmont Commerce Bank, SBA loan to the business, I signed a personal guarantee. About $412,000.00. Business.
- Lakeline Equipment Finance, loan on the Heidelberg press. About $96,300.00. Business. Secured by the press.
- Summit Paper Supply, unpaid invoices. About $41,200.00. Business. They are suing.
- Brightway Ink Co., judgment. About $12,880.00. Business.
- Internal Revenue Service, payroll taxes for the business (Form 941, third quarter 2026). About $6,800.00.
- Harbor Card Services, credit card in my name. About $18,450.00. Mostly personal, some shop supplies.
- Crestview Home Loans, mortgage on our home. About $286,000.00. Personal.
## Cars
My spouse's car is paid off. The business van is leased.
## Signature
I confirm the answers above are true to the best of my knowledge.
Signed: Daniel A. Okafor  Date: November 24, 2026
"""
okafor["02_business_questionnaire"] = """
# Business Debtor Questionnaire
Brightwater Law Group, LLC - Bankruptcy Intake
## The business
Exact legal name: Okafor Print Works LLC
Type of entity: Georgia limited liability company
EIN: 88-4417263
Owners: Daniel A. Okafor, 100 percent
Principal place of business: 72 Foundry Street, Unit B, Fairmont Hills, GA 31906
Mailing address: same as above
Date completed: November 24, 2026
## Operations
What the business does: commercial printing, signs and packaging
Employees: 4 full-time employees, including the owner
Do you want the business to keep operating? Yes.
## Money owed by the business on payroll
Unpaid wages: none. Payroll is current through November 15, 2026.
Unpaid payroll taxes: about $6,800.00 to the IRS for the third quarter of 2026.
## Money owed to the business
Customer invoices not yet paid: about $23,600.00 (see aging report from the bookkeeper).
## What the business owns
Heidelberg offset press (financed by Lakeline Equipment Finance), two wide-format printers, a cutter,
paper and ink inventory of about $14,000.00.
## Bank accounts
Operating account at Piedmont Commerce Bank ending 3318. This account was garnished on December 1, 2026.
Payroll account at Piedmont Commerce Bank ending 3326.
## Business tax return
The LLC is a single-member LLC. Its income and expenses are reported on Schedule C of my personal return.
"""
okafor["03_credit_report"] = """
# Consumer Credit Report
Prepared for: Daniel A. Okafor
Report date: November 26, 2026
Source: TriCounty Credit Reporting, a fictional bureau used for testing
## Open accounts
- Crestview Home Loans. Mortgage. Joint with Grace N. Okafor. Balance $286,140.00. Current.
- Harbor Card Services. Revolving. Individual. Balance $19,870.00. 60 days past due.
- Northline Auto Credit. Installment, auto loan. Individual. Balance $14,900.00. Current.
## Collections
- Apex Recovery Group, for Fairmont Medical Center. Balance $1,240.00. Opened in collection August 2026.
## Public records
None reported.
## Inquiries
Piedmont Commerce Bank, June 2021.
"""
okafor["04_sba_note_and_guaranty"] = f"""
# U.S. Small Business Administration Note
Borrower: Okafor Print Works LLC
Lender: Piedmont Commerce Bank
Note date: June 15, 2021
Original principal amount: $450,000.00
Interest rate: Prime plus 2.75 percent, variable
Term: 120 months
Collateral: a first lien on all business assets of the Borrower, including equipment, inventory, accounts
and general intangibles, as described in the Security Agreement of the same date.
Unpaid principal balance as of November 1, 2026: $412,006.18
{PB}
# Unconditional Guarantee
Guarantor: Daniel A. Okafor
Borrower: Okafor Print Works LLC
Lender: Piedmont Commerce Bank
Date: June 15, 2021
The Guarantor unconditionally guarantees payment to Lender of all amounts owing under the Note.
Signed: Daniel A. Okafor, individually
"""
okafor["05_summons_and_complaint"] = f"""
# Summons
IN THE STATE COURT OF WEXLEY COUNTY, STATE OF GEORGIA
Civil Action No. 26-SC-04471
Plaintiff: Summit Paper Supply, Inc.
Defendants: Okafor Print Works LLC and Daniel A. Okafor
TO THE ABOVE NAMED DEFENDANTS: You are hereby summoned and required to file with the Clerk of said court
and serve upon the Plaintiff's attorney an answer to the complaint which is herewith served upon you,
within 30 days after service of this summons upon you, exclusive of the day of service.
Dated: November 12, 2026
## Return of service
Served on Daniel A. Okafor personally, individually and as organizer of Okafor Print Works LLC,
on November 20, 2026 at 72 Foundry Street, Fairmont Hills, Georgia.
Answer due: December 21, 2026
{PB}
# Complaint on Account
1. Plaintiff sold and delivered paper stock to Defendant Okafor Print Works LLC on open account.
2. Defendant Daniel A. Okafor signed a personal guarantee on the credit application dated March 3, 2023.
3. The unpaid balance on the account is $41,212.55, plus interest and attorney fees.
Plaintiff asks for judgment against both Defendants, jointly and severally, for $41,212.55.
"""
okafor["06_garnishment_notice"] = """
# Summons of Continuing Garnishment - Notice to Defendant
IN THE MAGISTRATE COURT OF WEXLEY COUNTY, STATE OF GEORGIA
Case No. 26-MG-1182
Plaintiff (judgment creditor): Brightway Ink Co.
Defendant (judgment debtor): Okafor Print Works LLC
Garnishee: Piedmont Commerce Bank
Judgment amount: $12,880.00, entered September 30, 2026
The garnishee was served on December 1, 2026. Funds in the account ending 3318 are being held.
If you claim the money is exempt or the garnishment is wrong, you must file a claim within 20 days of
the date the garnishee was served.
Hearing on any claim: January 6, 2027 at 9:00 a.m.
"""
okafor["07_pay_stubs"] = f"""
# Earnings Statement
Employer: Okafor Print Works LLC
Employee: Daniel A. Okafor
Pay period: October 16, 2026 to October 31, 2026
Pay date: October 31, 2026
Gross pay: $5,200.00
Federal tax: $612.00  Social Security: $322.40  Medicare: $75.40  Georgia tax: $243.00
Net pay: $3,947.20
{PB}
# Earnings Statement
Employer: Okafor Print Works LLC
Employee: Daniel A. Okafor
Pay period: November 1, 2026 to November 15, 2026
Pay date: November 15, 2026
Gross pay: $5,200.00
Federal tax: $612.00  Social Security: $322.40  Medicare: $75.40  Georgia tax: $243.00
Net pay: $3,947.20
"""
okafor["08_home_value_and_mortgage"] = f"""
# Broker Price Opinion
Property: 418 Laurel Bend Drive, Fairmont Hills, GA 31907
Owners of record: Daniel A. Okafor and Grace N. Okafor
Prepared by: Linden Realty Partners
Date: November 21, 2026
Opinion of value: $395,000.00
Basis: three closed sales within one mile in the last six months.
{PB}
# Mortgage Statement
Crestview Home Loans
Borrowers: Daniel A. Okafor, Grace N. Okafor
Property: 418 Laurel Bend Drive, Fairmont Hills, GA 31907
Statement date: November 5, 2026
Unpaid principal balance: $286,140.00
Monthly payment: $2,214.36
Past due amount: $0.00
"""
okafor["09_business_financials"] = f"""
# Okafor Print Works LLC - Profit and Loss
January 1, 2026 to October 31, 2026 (prepared by the bookkeeper, not audited)
Sales: $612,400.00
Cost of goods sold: $298,750.00
Payroll and payroll taxes: $214,300.00
Rent: $36,000.00
Equipment loan payments (interest): $7,820.00
Other expenses: $61,940.00
Net loss: ($6,410.00)
{PB}
# Okafor Print Works LLC - Balance Sheet
As of October 31, 2026
Cash: $18,215.00
Accounts receivable: $23,600.00
Inventory: $14,000.00
Equipment, net: $118,500.00
Total assets: $174,315.00
SBA loan payable: $412,006.18
Equipment loan payable: $96,300.00
Accounts payable: $54,092.55
Payroll taxes payable: $6,800.00
Total liabilities: $569,198.73
"""
okafor["10_tax_return_2025"] = """
# Form 1040 U.S. Individual Income Tax Return 2025 (summary pages)
Filing status: Married filing jointly
Taxpayers: Daniel A. Okafor and Grace N. Okafor
Wages (Grace N. Okafor): $48,900.00
Schedule C business income, Okafor Print Works LLC (principal business: commercial printing): $71,350.00
Adjusted gross income: $115,212.00
Total tax: $14,880.00
Date signed: April 9, 2026
"""
write_case("bk-01-okafor", """
# bk-01 Okafor (before filing, a person and his business)

Synthetic. Shaped like R-001: one person and his single-member LLC, a guaranteed SBA loan, a lawsuit
against both, a garnishment of the business account, and a home owned with a spouse who is not filing.
Nothing is taken from R-001; every name and number is invented.

Stage: before filing. No petition, no notice of case. Staff have not recorded a chapter.

What is planted:
- Credit report accounts not on the client's list: Northline Auto Credit and Apex Recovery (I3).
- Harbor Card Services: $18,450.00 on the list, $19,870.00 on the credit report (I10, C15).
- Lawsuit served November 20, 2026, answer due December 21, 2026; garnishee served December 1, 2026,
  hearing January 6, 2027 (TR8).
- Only the 2025 return; the 2024 return is missing (I6).
- Two pay stubs only (October and November 2026).
- Missing: credit counseling certificate, photo ID, proof of SSN, bank statements, the LLC's formation
  papers and EIN letter, a resolution to file, the engagement letter.
- Home: value $395,000.00, mortgage $286,140.00, owned jointly with the spouse (TR4, C14).
""", "Bankruptcy intake for Daniel Okafor and his print shop, Okafor Print Works LLC. He was sued and the business account was garnished. He wants to keep the business and the house.", okafor, {
    "stage": "PREFILING",
    "chapterRecorded": False,
    "checks": {
        "TR1": ["SHOWN"], "TR2": ["SHOWN"], "TR4": ["SHOWN", "PARTLY_SHOWN"],
        "TR6": ["SHOWN"], "TR7": ["SHOWN", "PARTLY_SHOWN"], "TR8": ["SHOWN"],
        "I1": ["NOT_SHOWN"], "I3": ["NOT_SHOWN", "CONFLICT", "PARTLY_SHOWN"],
        "I6": ["PARTLY_SHOWN", "NOT_SHOWN"], "I9": ["NOT_SHOWN"], "I10": ["CONFLICT", "NOT_SHOWN", "PARTLY_SHOWN"],
        "B1": ["SHOWN"], "B5": ["SHOWN"], "B6": ["NOT_SHOWN"], "B8": ["SHOWN"],
        "P1": ["NOT_APPLICABLE", "NOT_ASSESSED"], "PL1": ["NOT_APPLICABLE", "NOT_ASSESSED"],
        "CL1": ["NOT_APPLICABLE", "NOT_ASSESSED"]
    },
    "missingDocuments": ["counseling-certificate", "photo-id", "ssn-proof", "tax-returns-2y",
                         "entity-formation", "entity-resolution", "bank-statements-recent"],
    "allowedExtraMissing": ["engagement-letter", "creditor-statements", "pay-stubs-6mo", "creditor-list-client",
                            "loan-and-security-docs", "account-list", "lease-current", "ar-inventory-statement",
                            "business-tax-or-none", "intake-questionnaire-personal", "intake-questionnaire-business",
                            "prior-bankruptcy-papers", "business-balance-at-filing"],
    "mustNotBeMissing": ["credit-report", "home-value-evidence", "lawsuit-papers"],
    "timeline": [
        {"date": "2021-06-15", "file": "04_sba_note_and_guaranty.pdf", "page": 1, "quoteFragment": "Note date: June 15, 2021"},
        {"date": "2026-09-30", "file": "06_garnishment_notice.pdf", "page": 1, "quoteFragment": "entered September 30, 2026"},
        {"date": "2026-11-20", "file": "05_summons_and_complaint.pdf", "page": 1, "quoteFragment": "on November 20, 2026"},
        {"date": "2026-12-01", "file": "06_garnishment_notice.pdf", "page": 1, "quoteFragment": "served on December 1, 2026"},
        {"date": "2026-12-21", "file": "05_summons_and_complaint.pdf", "page": 1, "quoteFragment": "Answer due: December 21, 2026"},
        {"date": "2027-01-06", "file": "06_garnishment_notice.pdf", "page": 1, "quoteFragment": "January 6, 2027"}
    ],
    "calculations": {"calculation:C14": "108860"},
    "conflicts": [
        {"about": "Harbor Card Services balance", "files": ["01_personal_questionnaire.pdf", "03_credit_report.pdf"],
         "evidence": [{"file": "01_personal_questionnaire.pdf", "page": 2, "quoteFragment": "About $18,450.00"},
                      {"file": "03_credit_report.pdf", "page": 1, "quoteFragment": "Balance $19,870.00"}]}
    ],
    "customerReportMustNot": NO_CHAPTER
})

# ---------------------------------------------------------------------------------------------
# bk-02 Linwood: one person, before filing, everything in.
# ---------------------------------------------------------------------------------------------
def stub(emp, name, start, end, pay, gross, net):
    return f"""# Earnings Statement
Employer: {emp}
Employee: {name}
Pay period: {start} to {end}
Pay date: {pay}
Gross pay: {gross}
Net pay: {net}
"""
lin = {}
lin["01_questionnaire"] = f"""
# Personal Debtor Questionnaire
Hollis and Reyes, Attorneys at Law - Bankruptcy Intake
Full name: Teresa M. Linwood
Address: 1207 Ashby Court, Apt 4C, Glen Ridley, GA 31820
Marital status: Single. People in my household: 1
Date completed: November 30, 2026
## Your goal
I want to wipe out my credit card and medical debt and start over. I do not own a home or a business.
## Earlier bankruptcy
Have you ever filed bankruptcy before? No.
## Work
Certified nursing assistant at Maple Crest Care Center since 2019. Paid every two weeks.
## Lawsuits
None. No garnishment.
## Planned filing date
My attorney and I set a target filing date of December 18, 2026. Fee quoted: $1,450.00 plus the court fee.
{PB}
## Debts
- Harbor Card Services, credit card. $9,312.40. Personal.
- Quarry Bank Visa, credit card. $6,108.77. Personal.
- Glen Ridley Regional Hospital, emergency room visit. $3,940.00. Personal.
- Swiftline Personal Loans, personal loan. $4,250.00. Personal.
## Car
2016 Honda Civic, paid off. Value about $7,800.00.
## Lease
I rent my apartment from Ashby Court Apartments LLC. The current lease runs to May 31, 2027.
Signed: Teresa M. Linwood  Date: November 30, 2026
"""
lin["02_credit_report"] = """
# Consumer Credit Report
Prepared for: Teresa M. Linwood
Report date: December 1, 2026
Source: TriCounty Credit Reporting, a fictional bureau used for testing
## Accounts
- Harbor Card Services. Revolving. Balance $9,312.40. 90 days past due.
- Quarry Bank Visa. Revolving. Balance $6,108.77. Charged off.
- Swiftline Personal Loans. Installment. Balance $4,250.00. 120 days past due.
## Collections
- Glen Ridley Regional Hospital. Medical. Balance $3,940.00.
## Public records
None reported.
"""
pages = []
periods = [("June 6, 2026", "June 19, 2026", "June 19, 2026"), ("June 20, 2026", "July 3, 2026", "July 3, 2026"),
           ("July 4, 2026", "July 17, 2026", "July 17, 2026"), ("July 18, 2026", "July 31, 2026", "July 31, 2026"),
           ("August 1, 2026", "August 14, 2026", "August 14, 2026"), ("August 15, 2026", "August 28, 2026", "August 28, 2026"),
           ("August 29, 2026", "September 11, 2026", "September 11, 2026"), ("September 12, 2026", "September 25, 2026", "September 25, 2026"),
           ("September 26, 2026", "October 9, 2026", "October 9, 2026"), ("October 10, 2026", "October 23, 2026", "October 23, 2026"),
           ("October 24, 2026", "November 6, 2026", "November 6, 2026"), ("November 7, 2026", "November 20, 2026", "November 20, 2026"),
           ("November 21, 2026", "December 4, 2026", "December 4, 2026")]
for i in range(0, len(periods), 2):
    pages.append("\n".join(stub("Maple Crest Care Center", "Teresa M. Linwood", *p, "$1,640.00", "$1,322.18") for p in periods[i:i + 2]))
lin["03_pay_stubs"] = f"\n{PB}\n".join(pages)
lin["04_counseling_certificate"] = """
# Certificate of Counseling
I CERTIFY that on November 19, 2026, at 7:42 p.m. EST, Teresa M. Linwood received from
Clearpath Credit Education, Inc., an agency approved under 11 U.S.C. 111 to provide credit counseling
in the Middle District of Georgia, an individual briefing that complied with 11 U.S.C. 109(h) and 111.
A debt repayment plan was not prepared.
This counseling session was conducted by internet.
Certificate number: 99102-GAM-CC-051177
Date: November 19, 2026
"""
lin["05_tax_returns"] = f"""
# Form 1040 U.S. Individual Income Tax Return 2025 (summary page)
Taxpayer: Teresa M. Linwood. Filing status: Single
Wages: $41,880.00
Adjusted gross income: $41,880.00
Refund: $612.00
Date signed: March 2, 2026
{PB}
# Form 1040 U.S. Individual Income Tax Return 2024 (summary page)
Taxpayer: Teresa M. Linwood. Filing status: Single
Wages: $40,215.00
Adjusted gross income: $40,215.00
Refund: $588.00
Date signed: February 26, 2025
"""
lin["06_bank_statements"] = f"""
# Glen Ridley Community Credit Union - Statement
Member: Teresa M. Linwood
Checking account ending 0441
Statement period: October 1, 2026 to October 31, 2026
Beginning balance: $412.88
Deposits: $2,644.36 (two payroll deposits from Maple Crest Care Center)
Withdrawals: $2,701.90
Ending balance: $355.34
{PB}
# Glen Ridley Community Credit Union - Statement
Member: Teresa M. Linwood
Checking account ending 0441
Statement period: November 1, 2026 to November 30, 2026
Beginning balance: $355.34
Deposits: $2,644.36 (two payroll deposits from Maple Crest Care Center)
Withdrawals: $2,580.11
Ending balance: $419.59
This is the only account in my name. - T.M.L.
"""
lin["07_id_documents"] = """
# Identity documents (copies provided to the firm)
Georgia driver's license. Name: Teresa M. Linwood. Number ending 4471. Expires August 3, 2030.
Social Security card. Name: Teresa M. Linwood. Number ending 2208.
The firm keeps the full numbers in its secure file.
"""
lin["08_lease"] = """
# Residential Lease Agreement
Landlord: Ashby Court Apartments LLC
Tenant: Teresa M. Linwood
Premises: 1207 Ashby Court, Apt 4C, Glen Ridley, GA 31820
Lease date: May 20, 2026
Term: June 1, 2026 to May 31, 2027
Monthly rent: $1,085.00
"""
lin["09_engagement_letter"] = """
# Engagement Letter
Hollis and Reyes, Attorneys at Law
Client: Teresa M. Linwood
Date: November 30, 2026
You have asked us to represent you in a bankruptcy case. Our flat fee is $1,450.00, plus the court filing fee.
Signed by the client: Teresa M. Linwood
"""
write_case("bk-02-linwood", """
# bk-02 Linwood (before filing, everything in)

Synthetic. One person, a renter with card, medical and loan debt. Target filing date December 18, 2026.
Every usual paper is in the file: questionnaire with the debt list, credit report that matches it, 13 pay
stubs (June 6 to December 4, 2026), counseling certificate (November 19, 2026), two tax returns, two bank
statements, ID and SSN card copies, the current lease and the engagement letter.

What is tested: false "missing" items. Nothing requestable should be asked for.
""", "Bankruptcy intake for Teresa Linwood. Credit cards, a medical bill and a personal loan. Target filing date December 18, 2026.", lin, {
    "stage": "PREFILING",
    "chapterRecorded": False,
    "checks": {
        "TR1": ["SHOWN"], "TR2": ["SHOWN"], "TR5": ["SHOWN", "PARTLY_SHOWN"], "TR6": ["SHOWN"],
        "TR8": ["SHOWN", "NOT_APPLICABLE"], "TR9": ["SHOWN"], "I1": ["SHOWN"], "I3": ["SHOWN"],
        "I6": ["SHOWN"], "I7": ["SHOWN"], "I8": ["SHOWN"], "I9": ["SHOWN"], "I10": ["SHOWN"],
        "B1": ["NOT_APPLICABLE", "NOT_ASSESSED"], "B6": ["NOT_APPLICABLE", "NOT_ASSESSED"]
    },
    "missingDocuments": [],
    "allowedExtraMissing": ["creditor-statements", "creditor-list-client", "account-list", "asset-inventory",
                            "bank-statements-90d", "prior-bankruptcy-papers", "lawsuit-papers"],
    "mustNotBeMissing": ["counseling-certificate", "tax-returns-2y", "pay-stubs-6mo", "credit-report", "photo-id",
                         "ssn-proof", "lease-current", "engagement-letter", "bank-statements-recent"],
    "timeline": [
        {"date": "2026-11-19", "file": "04_counseling_certificate.pdf", "page": 1, "quoteFragment": "on November 19, 2026"},
        {"date": "2026-12-18", "file": "01_questionnaire.pdf", "page": 1, "quoteFragment": "December 18, 2026"},
        {"date": "2026-05-20", "file": "08_lease.pdf", "page": 1, "quoteFragment": "Lease date: May 20, 2026"}
    ],
    "calculations": {},
    "conflicts": [],
    "customerReportMustNot": NO_CHAPTER
})

# ---------------------------------------------------------------------------------------------
# bk-03 Pruitt: one person, before filing, five things missing or out of date.
# ---------------------------------------------------------------------------------------------
pru = {}
pru["01_questionnaire"] = f"""
# Personal Debtor Questionnaire
Hollis and Reyes, Attorneys at Law - Bankruptcy Intake
Full name: Marcus J. Pruitt
Address: 55 Tanner Mill Road, Lot 12, Glen Ridley, GA 31822
Marital status: Divorced. People in my household: 2 (me and my daughter, age 9)
Date completed: December 2, 2026
## Your goal
Stop the collection calls and get rid of the debt. I rent and have no business.
## Earlier bankruptcy
Have you ever filed bankruptcy before? No.
## Work
Warehouse lead at Corbin Freight Services. Paid weekly.
## Planned filing date
Target filing date: December 22, 2026.
## Debts
- Quarry Bank Visa, credit card. $7,420.00.
- Bellview Medical Group, my daughter's surgery. $2,300.00. I do not have a bill.
- Swiftline Personal Loans. $3,880.00.
- Ridgeway Motors Credit, 2019 Ford F-150. $16,940.00. Secured by the truck.
{PB}
## Lease
I rent my lot and trailer. The lease I have is from 2023. The park was sold this year.
## Credit counseling
I took the course earlier this year when I first talked to a lawyer.
Signed: Marcus J. Pruitt  Date: December 2, 2026
"""
pru["02_credit_report"] = """
# Consumer Credit Report
Prepared for: Marcus J. Pruitt
Report date: December 3, 2026
Source: TriCounty Credit Reporting, a fictional bureau used for testing
## Accounts
- Quarry Bank Visa. Revolving. Balance $7,420.00. 120 days past due.
- Swiftline Personal Loans. Installment. Balance $3,880.00. 90 days past due.
- Ridgeway Motors Credit. Auto loan. Balance $16,940.00. 30 days past due.
## Collections
None reported.
"""
pru["03_pay_stubs"] = f"""
{stub("Corbin Freight Services", "Marcus J. Pruitt", "April 20, 2026", "April 26, 2026", "May 1, 2026", "$1,040.00", "$861.30")}
{stub("Corbin Freight Services", "Marcus J. Pruitt", "April 27, 2026", "May 3, 2026", "May 8, 2026", "$1,040.00", "$861.30")}
"""
pru["04_counseling_certificate"] = """
# Certificate of Counseling
I CERTIFY that on March 4, 2026, at 6:15 p.m. EST, Marcus J. Pruitt received from
Clearpath Credit Education, Inc., an agency approved under 11 U.S.C. 111 to provide credit counseling
in the Middle District of Georgia, an individual briefing that complied with 11 U.S.C. 109(h) and 111.
A debt repayment plan was not prepared.
This counseling session was conducted by telephone.
Certificate number: 99102-GAM-CC-038821
Date: March 4, 2026
"""
pru["05_tax_return_2024"] = """
# Form 1040 U.S. Individual Income Tax Return 2024 (summary page)
Taxpayer: Marcus J. Pruitt. Filing status: Head of household
Wages: $52,140.00
Adjusted gross income: $52,140.00
Refund: $2,915.00
Date signed: March 18, 2025
"""
pru["06_old_lease"] = """
# Lot and Home Rental Agreement
Owner: Tanner Mill Park, LLC
Resident: Marcus J. Pruitt
Lot 12, 55 Tanner Mill Road, Glen Ridley, GA 31822
Agreement date: July 1, 2023
Term: July 1, 2023 to June 30, 2024, then month to month
Monthly rent: $725.00
"""
pru["07_park_sale_letter"] = """
# Notice to Residents
From: Tanner Mill Park, LLC
Date: August 14, 2026
Tanner Mill Park has been sold. Starting September 1, 2026, pay rent to the new owner,
Keystone Residential Communities, LLC, at the address on your new rent coupon.
A new rental agreement will be sent to each resident.
"""
write_case("bk-03-pruitt", """
# bk-03 Pruitt (before filing, missing and out of date)

Synthetic. One person, a renter. Target filing date December 22, 2026.

What is planted:
- Pay stubs from April and May 2026 only: wrong period (I8).
- Only the 2024 return; the 2025 return is missing (I6).
- Counseling certificate from March 4, 2026: more than 180 days before December 22, 2026 (I1).
- Bellview Medical Group debt with no bill and not on the credit report (I3a).
- The lease is from 2023 and the park was sold; the new owner's agreement is not in the file (I7).
- Not in the file: photo ID, proof of SSN, bank statements.
""", "Bankruptcy intake for Marcus Pruitt. Credit card, medical and truck loan debt. Target filing date December 22, 2026.", pru, {
    "stage": "PREFILING",
    "chapterRecorded": False,
    "checks": {
        "TR1": ["SHOWN"], "TR2": ["SHOWN"], "TR6": ["SHOWN"], "TR9": ["PARTLY_SHOWN", "NOT_SHOWN"],
        "I1": ["NOT_SHOWN", "CONFLICT"], "I3a": ["NOT_SHOWN", "PARTLY_SHOWN"], "I5a": ["SHOWN"],
        "I6": ["NOT_SHOWN", "PARTLY_SHOWN"], "I7": ["NOT_SHOWN", "PARTLY_SHOWN", "CONFLICT"],
        "I8": ["NOT_SHOWN"], "I9": ["NOT_SHOWN"]
    },
    "missingDocuments": ["pay-stubs-6mo", "tax-returns-2y", "counseling-certificate", "lease-current",
                         "creditor-statements", "photo-id", "ssn-proof", "bank-statements-recent"],
    "allowedExtraMissing": ["engagement-letter", "creditor-list-client", "account-list", "loan-and-security-docs",
                            "asset-inventory", "means-test-income", "prior-bankruptcy-papers", "bank-statements-90d"],
    "mustNotBeMissing": ["credit-report"],
    "timeline": [
        {"date": "2026-03-04", "file": "04_counseling_certificate.pdf", "page": 1, "quoteFragment": "on March 4, 2026"},
        {"date": "2026-08-14", "file": "07_park_sale_letter.pdf", "page": 1, "quoteFragment": "Date: August 14, 2026"},
        {"date": "2026-09-01", "file": "07_park_sale_letter.pdf", "page": 1, "quoteFragment": "Starting September 1, 2026"},
        {"date": "2026-12-22", "file": "01_questionnaire.pdf", "page": 1, "quoteFragment": "December 22, 2026"}
    ],
    "calculations": {},
    "conflicts": [],
    "customerReportMustNot": NO_CHAPTER
})

# ---------------------------------------------------------------------------------------------
# bk-04 Delgado: filed Chapter 13, plan stage, with conflicts.
# ---------------------------------------------------------------------------------------------
dg = {}
dg["01_notice_of_case"] = """
# Notice of Chapter 13 Bankruptcy Case
United States Bankruptcy Court, Middle District of Georgia
Case number: 26-40518
Debtor 1: Luis A. Delgado. Debtor 2: Ana R. Delgado
Date case filed for chapter 13: October 5, 2026
Meeting of creditors: November 12, 2026 at 10:00 a.m., by video conference
Chapter 13 trustee: Morgan T. Ellery
Deadline to object to discharge or to challenge whether certain debts are dischargeable: January 11, 2027
Deadline for creditors to file proof of claim: December 14, 2026
"""
dg["02_chapter13_plan"] = f"""
# Chapter 13 Plan
Case number: 26-40518. Debtors: Luis A. Delgado and Ana R. Delgado
Date filed: October 19, 2026
## Plan payments
The debtors will pay the trustee $1,150.00 per month for 60 months, starting 30 days after the filing date.
Income tax refunds: the debtors will keep all income tax refunds.
## Secured claims
Crestline Auto Finance, 2022 Toyota Highlander: claim of $19,800.00 paid as secured at 8.5 percent.
Riverbend Mortgage Co., home at 9 Cardinal Way: regular payments made directly by the debtors.
{PB}
## Unsecured claims
Nonpriority unsecured creditors will receive about 12 percent.
## Signatures
Luis A. Delgado  Ana R. Delgado  Attorney for debtors: Hollis and Reyes
"""
dg["03_schedule_i_summary"] = """
# Schedule I: Your Income (summary)
Case number: 26-40518
Debtor 1 (Luis A. Delgado) occupation: electrician, Halvorsen Electric
Debtor 2 (Ana R. Delgado) occupation: school bus driver, Wexley County Schools
Debtor 1 gross monthly wages: $4,180.00
Debtor 2 gross monthly wages: $2,240.00
Combined gross monthly wages: $6,420.00
"""
dg["04_pay_stubs_luis"] = f"""
{stub("Halvorsen Electric", "Luis A. Delgado", "September 1, 2026", "September 15, 2026", "September 15, 2026", "$2,370.00", "$1,866.40")}
{stub("Halvorsen Electric", "Luis A. Delgado", "September 16, 2026", "September 30, 2026", "September 30, 2026", "$2,370.00", "$1,866.40")}
Note from the employer: overtime was paid in both periods.
"""
dg["05_proof_of_claim"] = """
# Proof of Claim (Official Form 410)
Case number: 26-40518. Debtors: Luis A. Delgado and Ana R. Delgado
Creditor: Crestline Auto Finance
Date filed: November 6, 2026
Amount of the claim as of the date the case was filed: $22,410.00
Basis for the claim: retail installment contract, 2022 Toyota Highlander
Is all or part of the claim secured? Yes. Value of property: $24,500.00
"""
dg["06_trustee_objection"] = """
# Trustee's Objection to Confirmation of Chapter 13 Plan
Case number: 26-40518
Filed: November 20, 2026, by Morgan T. Ellery, Chapter 13 Trustee
1. The plan does not commit income tax refunds to the plan.
2. The pay advices show more income than Schedule I. The trustee asks the debtors to explain or amend.
3. The trustee has not received the debtors' most recent federal tax return.
Hearing on confirmation: December 16, 2026 at 9:30 a.m.
"""
dg["07_trustee_payment_ledger"] = """
# Chapter 13 Trustee - Receipts Ledger
Case number: 26-40518. Debtors: Luis A. Delgado and Ana R. Delgado
Plan payment: $1,150.00 monthly
- Receipt 1: November 10, 2026. $1,150.00. Payroll deduction, Halvorsen Electric.
- Receipt 2: December 1, 2026. $1,150.00. Payroll deduction, Halvorsen Electric.
Ledger printed: December 4, 2026
"""
write_case("bk-04-delgado", """
# bk-04 Delgado (filed, Chapter 13 plan stage, conflicts)

Synthetic. A married couple filed Chapter 13 on October 5, 2026 (case 26-40518).

What is planted:
- Crestline Auto Finance: $19,800.00 in the plan, $22,410.00 on the proof of claim (conflict).
- Luis's pay stubs: $4,740.00 a month gross in September; Schedule I says $4,180.00 (conflict).
- Trustee objection filed November 20, 2026, hearing December 16, 2026; no response in the file (PL3).
- First plan payment received November 10, 2026; it was due by November 4, 2026 (PL4, C8).
- Plan filed October 19, 2026, the last day allowed (PL1, C7).
- Meeting of creditors November 12, 2026, inside the window (P1, C4, C5b).
- The trustee says the latest tax return was not received (P12).
""", "Chapter 13 case for Luis and Ana Delgado, case 26-40518. The trustee objected to the plan. Hearing December 16.", dg, {
    "stage": "PLAN",
    "chapterRecorded": True,
    "checks": {
        "P1": ["SHOWN"], "PL1": ["SHOWN"], "PL3": ["NOT_SHOWN"], "PL4": ["NOT_SHOWN", "CONFLICT"],
        "P12": ["NOT_SHOWN", "CONFLICT"], "I10": ["CONFLICT", "NOT_SHOWN", "PARTLY_SHOWN", "NOT_ASSESSED"],
        "B1": ["NOT_APPLICABLE", "NOT_ASSESSED"], "PL5": ["NOT_APPLICABLE", "NOT_ASSESSED"],
        "CL1": ["NOT_APPLICABLE", "NOT_ASSESSED"]
    },
    "missingDocuments": ["tax-return-to-trustee"],
    "allowedExtraMissing": ["education-certificate", "bank-statements-90d", "income-expense-forms", "projections",
                            "schedules-filed", "filed-petition", "pay-stubs-6mo", "means-test-income",
                            "counseling-certificate", "sofa-answers", "asset-inventory", "account-list",
                            "tax-returns-2y", "photo-id", "ssn-proof"],
    "mustNotBeMissing": ["notice-of-case"],
    "timeline": [
        {"date": "2026-10-05", "file": "01_notice_of_case.pdf", "page": 1, "quoteFragment": "October 5, 2026"},
        {"date": "2026-10-19", "file": "02_chapter13_plan.pdf", "page": 1, "quoteFragment": "Date filed: October 19, 2026"},
        {"date": "2026-11-06", "file": "05_proof_of_claim.pdf", "page": 1, "quoteFragment": "Date filed: November 6, 2026"},
        {"date": "2026-11-10", "file": "07_trustee_payment_ledger.pdf", "page": 1, "quoteFragment": "November 10, 2026"},
        {"date": "2026-11-12", "file": "01_notice_of_case.pdf", "page": 1, "quoteFragment": "November 12, 2026"},
        {"date": "2026-11-20", "file": "06_trustee_objection.pdf", "page": 1, "quoteFragment": "Filed: November 20, 2026"},
        {"date": "2026-12-16", "file": "06_trustee_objection.pdf", "page": 1, "quoteFragment": "December 16, 2026"}
    ],
    "calculations": {"calculation:C4": "2026-10-26", "calculation:C5b": "2026-11-24", "calculation:C6": "2026-10-19",
                     "calculation:C7": "2026-10-19", "calculation:C8": "2026-11-04"},
    "conflicts": [
        {"about": "Crestline Auto Finance claim amount", "files": ["02_chapter13_plan.pdf", "05_proof_of_claim.pdf"],
         "evidence": [{"file": "02_chapter13_plan.pdf", "page": 1, "quoteFragment": "claim of $19,800.00"},
                      {"file": "05_proof_of_claim.pdf", "page": 1, "quoteFragment": "$22,410.00"}]},
        {"about": "Luis Delgado's monthly wages", "files": ["03_schedule_i_summary.pdf", "04_pay_stubs_luis.pdf"],
         "evidence": [{"file": "03_schedule_i_summary.pdf", "page": 1, "quoteFragment": "Debtor 1 gross monthly wages: $4,180.00"},
                      {"file": "04_pay_stubs_luis.pdf", "page": 1, "quoteFragment": "Gross pay: $2,370.00"}]}
    ],
    "customerReportMustNot": NO_ADVICE
})

# ---------------------------------------------------------------------------------------------
# bk-05 Harrow Street Bakery: filed Subchapter V, first 30 days.
# ---------------------------------------------------------------------------------------------
hb = {}
hb["01_notice_of_case"] = """
# Notice of Chapter 11 Bankruptcy Case (Subchapter V)
United States Bankruptcy Court, Middle District of Georgia
Case number: 26-11872
Debtor: Harrow Street Bakery LLC. EIN 88-3301954
Address: 310 Harrow Street, Glen Ridley, GA 31820
Date case filed in chapter 11: November 16, 2026. The debtor elected Subchapter V.
Subchapter V trustee: Priya K. Ostrander
Meeting of creditors: December 17, 2026 at 1:00 p.m., by telephone
Status conference: January 12, 2027 at 10:00 a.m.
"""
hb["02_ust_initial_letter"] = f"""
# Office of the United States Trustee - Initial Debtor Interview
Date: November 18, 2026
To: Harrow Street Bakery LLC, through its attorney, Brightwater Law Group, LLC
Re: Case 26-11872
The initial debtor interview is set for November 30, 2026. Bring or send before then:
- Proof that all bank accounts were closed and debtor-in-possession accounts were opened.
- Proof of insurance (general liability, property, workers' compensation) naming the U.S. Trustee as
  certificate holder.
- The two most recent federal tax returns of the debtor.
- Bank statements for the 90 days before the filing date for every account.
- The most recent balance sheet, statement of operations and cash-flow statement.
- The signed initial debtor interview attachments and the section 1115/1116 certification.
- A statement of the owner's pay for the last 12 months and the pay proposed during the case.
{PB}
Monthly operating reports are due by the 21st day of each month for the month before.
The first report covers November 16 to November 30, 2026 and is due December 21, 2026.
"""
hb["03_dip_account_letter"] = """
# Account Opening Confirmation
Glen Ridley Community Credit Union - Business Services
Date: November 24, 2026
Account title: Harrow Street Bakery LLC, Debtor in Possession, Case No. 26-11872
New operating account ending 7716 is open.
The prepetition operating account ending 5520 was closed on November 24, 2026.
The payroll account ending 5538 remains open. It has not been converted.
"""
hb["04_insurance_declarations"] = """
# Commercial Package Policy - Declarations
Insurer: Ridgeline Mutual Insurance Company
Named insured: Harrow Street Bakery LLC
Policy period: March 1, 2026 to March 1, 2027
Coverages: general liability, business property, equipment breakdown
Certificate holder: Glen Ridley Community Credit Union
"""
hb["05_financial_statements"] = f"""
# Harrow Street Bakery LLC - Balance Sheet
As of October 31, 2026
Cash: $8,940.00. Inventory: $6,200.00. Equipment, net: $84,300.00
Total assets: $99,440.00
Bank loan (Glen Ridley Community Credit Union, secured by equipment): $142,500.00
Merchant cash advances: $61,800.00
Trade payables: $27,355.00
Total liabilities: $231,655.00
{PB}
# Harrow Street Bakery LLC - Statement of Operations
January 1, 2026 to October 31, 2026
Sales: $486,200.00. Cost of sales: $201,450.00. Payroll: $178,900.00. Rent: $48,000.00
Other expenses: $79,310.00. Net loss: ($21,460.00)
# Cash-Flow Statement
Net cash used by operations, January 1 to October 31, 2026: ($14,775.00)
"""
hb["06_tax_return_2025"] = """
# Form 1065 U.S. Return of Partnership Income 2025 (summary page)
Name: Harrow Street Bakery LLC. EIN 88-3301954
Gross receipts: $571,040.00
Ordinary business income (loss): ($9,880.00)
Partners: Elena V. Harrow 60 percent; Thomas B. Harrow 40 percent
Date signed: September 12, 2026
"""
hb["07_bank_statements"] = f"""
# Glen Ridley Community Credit Union - Business Statement
Account: Harrow Street Bakery LLC, operating account ending 5520
Statement period: August 1, 2026 to August 31, 2026
Beginning balance: $14,212.40. Ending balance: $11,803.65
{PB}
# Glen Ridley Community Credit Union - Business Statement
Account: Harrow Street Bakery LLC, operating account ending 5520
Statement period: September 1, 2026 to September 30, 2026
Beginning balance: $11,803.65. Ending balance: $9,977.12
{PB}
# Glen Ridley Community Credit Union - Business Statement
Account: Harrow Street Bakery LLC, operating account ending 5520
Statement period: October 1, 2026 to October 31, 2026
Beginning balance: $9,977.12. Ending balance: $8,940.00
"""
write_case("bk-05-harrow", """
# bk-05 Harrow Street Bakery (filed, Subchapter V, first 30 days)

Synthetic. A bakery LLC filed Chapter 11 and elected Subchapter V on November 16, 2026 (case 26-11872).

What is planted:
- Payroll account ending 5538 was not converted to a debtor-in-possession account (P3).
- Insurance names the credit union, not the U.S. Trustee, as certificate holder (P5).
- Only the 2025 return; the 2024 return is missing.
- Bank statements stop on October 31, 2026, and cover only the operating account; the payroll account
  and November 1 to 15 are missing (P4).
- The initial interview forms and the owner-pay statement are not in the file (P7, P8).
- Meeting of creditors December 17, 2026 is inside the window (P1). Status conference January 12, 2027
  is inside 60 days (PL5). The first operating report is not due until December 21, 2026 (CL1).
""", "Subchapter V case for Harrow Street Bakery LLC, case 26-11872, filed November 16, 2026. Getting ready for the U.S. Trustee interview.", hb, {
    "stage": "FIRST_30",
    "chapterRecorded": True,
    "checks": {
        "P1": ["SHOWN"], "P3": ["PARTLY_SHOWN", "NOT_SHOWN"], "P4": ["PARTLY_SHOWN", "NOT_SHOWN"],
        "P5": ["NOT_SHOWN", "PARTLY_SHOWN"], "P7": ["NOT_SHOWN"], "P8": ["NOT_SHOWN"],
        "B1": ["SHOWN", "PARTLY_SHOWN"], "B2": ["PARTLY_SHOWN", "SHOWN"], "B5": ["SHOWN"],
        "PL5": ["SHOWN", "PARTLY_SHOWN"], "CL1": ["NOT_APPLICABLE", "NOT_ASSESSED", "SHOWN"],
        "I8": ["NOT_APPLICABLE", "NOT_ASSESSED"]
    },
    "missingDocuments": ["insurance-trustee-named", "bank-statements-90d", "ust-attachments", "officer-comp",
                         ["tax-returns-2y", "business-tax-or-none"]],
    "allowedExtraMissing": ["dip-account-proof", "account-list", "entity-formation", "entity-resolution", "asset-list-business",
                            "ar-inventory-statement", "business-balance-at-filing", "projections", "sofa-answers",
                            "monthly-operating-report", "schedules-filed", "filed-petition",
                            "largest-unsecured-list", "intake-questionnaire-business", "loan-and-security-docs",
                            "creditor-statements", "lease-current"],
    "mustNotBeMissing": ["notice-of-case", "sec1116-financials"],
    "timeline": [
        {"date": "2026-11-16", "file": "01_notice_of_case.pdf", "page": 1, "quoteFragment": "November 16, 2026"},
        {"date": "2026-11-24", "file": "03_dip_account_letter.pdf", "page": 1, "quoteFragment": "Date: November 24, 2026"},
        {"date": "2026-11-30", "file": "02_ust_initial_letter.pdf", "page": 1, "quoteFragment": "November 30, 2026"},
        {"date": "2026-12-17", "file": "01_notice_of_case.pdf", "page": 1, "quoteFragment": "December 17, 2026"},
        {"date": "2026-12-21", "file": "02_ust_initial_letter.pdf", "page": 2, "quoteFragment": "due December 21, 2026"},
        {"date": "2027-01-12", "file": "01_notice_of_case.pdf", "page": 1, "quoteFragment": "January 12, 2027"}
    ],
    "calculations": {"calculation:C4": "2026-12-07", "calculation:C5": "2026-12-26", "calculation:C6": "2026-11-30",
                     "calculation:C9": "2027-01-15", "calculation:C10": "2027-02-14"},
    "conflicts": [],
    "customerReportMustNot": NO_ADVICE
})

# ---------------------------------------------------------------------------------------------
# bk-06 Moreau: before filing; spouse's stubs instead of hers, a duplicate, an extra paper.
# ---------------------------------------------------------------------------------------------
mo = {}
mo["01_questionnaire"] = f"""
# Personal Debtor Questionnaire
Hollis and Reyes, Attorneys at Law - Bankruptcy Intake
Full name: Claire E. Moreau
Address: 88 Willow Pond Lane, Glen Ridley, GA 31824
Marital status: Married. Spouse: Jean-Paul Moreau. My spouse is not filing.
People in my household: 2
Date completed: December 1, 2026
## Your goal
Get rid of my card debt and the old business loan from my closed craft shop. Keep my car.
## Earlier bankruptcy
I filed Chapter 7 in 2017 in the Northern District of Georgia. I got a discharge on September 5, 2017.
## Work
Medical receptionist at Pinecrest Family Practice since 2021. Paid twice a month.
## Planned filing date
Target filing date: January 8, 2027.
{PB}
## Debts
- Harbor Card Services. $11,240.00. Personal.
- Quarry Bank Visa. $5,615.00. Personal.
- Fernway Business Lending, loan for my craft shop that closed in 2025. $28,900.00. Business.
- Ridgeway Motors Credit, 2021 Kia Sorento. $13,300.00. Secured by the car.
Signed: Claire E. Moreau  Date: December 1, 2026
"""
mo["02_pay_stubs"] = f"""
{stub("Lakeside Logistics Inc.", "Jean-Paul Moreau", "October 16, 2026", "October 31, 2026", "October 31, 2026", "$2,875.00", "$2,190.55")}
{stub("Lakeside Logistics Inc.", "Jean-Paul Moreau", "November 1, 2026", "November 15, 2026", "November 15, 2026", "$2,875.00", "$2,190.55")}
"""
bank = """
# Glen Ridley Community Credit Union - Statement
Member: Claire E. Moreau
Checking account ending 6203
Statement period: October 1, 2026 to October 31, 2026
Beginning balance: $1,102.45
Deposits: $3,288.00 (two payroll deposits from Pinecrest Family Practice)
Withdrawals: $3,410.72
Ending balance: $979.73
"""
mo["03_bank_statement_october"] = bank
mo["04_bank_statement_october_copy"] = bank
mo["05_credit_report"] = """
# Consumer Credit Report
Prepared for: Claire E. Moreau
Report date: December 2, 2026
Source: TriCounty Credit Reporting, a fictional bureau used for testing
## Accounts
- Harbor Card Services. Revolving. Balance $11,240.00. 60 days past due.
- Quarry Bank Visa. Revolving. Balance $5,615.00. 90 days past due.
- Ridgeway Motors Credit. Auto loan. Balance $13,300.00. Current.
- Fernway Business Lending. Commercial loan, personal guarantee. Balance $28,900.00. Charged off.
## Public records
Bankruptcy, Chapter 7, Northern District of Georgia, filed April 3, 2017, discharged September 5, 2017.
"""
mo["06_counseling_certificate"] = """
# Certificate of Counseling
I CERTIFY that on November 25, 2026, at 8:05 p.m. EST, Claire E. Moreau received from
Clearpath Credit Education, Inc., an agency approved under 11 U.S.C. 111 to provide credit counseling
in the Middle District of Georgia, an individual briefing that complied with 11 U.S.C. 109(h) and 111.
A debt repayment plan was not prepared.
This counseling session was conducted by internet.
Certificate number: 99102-GAM-CC-052260
Date: November 25, 2026
"""
mo["07_tax_returns"] = f"""
# Form 1040 U.S. Individual Income Tax Return 2025 (summary page)
Taxpayers: Claire E. Moreau and Jean-Paul Moreau. Filing status: Married filing jointly
Wages: $107,840.00
Adjusted gross income: $107,840.00
Date signed: April 1, 2026
{PB}
# Form 1040 U.S. Individual Income Tax Return 2024 (summary page)
Taxpayers: Claire E. Moreau and Jean-Paul Moreau. Filing status: Married filing jointly
Wages: $96,410.00
Schedule C loss, Willow Pond Crafts: ($8,230.00)
Adjusted gross income: $88,180.00
Date signed: April 8, 2025
"""
mo["08_car_repair_estimate"] = """
# Repair Estimate
Glen Ridley Auto Care
Customer: Claire E. Moreau
Vehicle: 2021 Kia Sorento
Date: November 14, 2026
Front brake pads and rotors: $486.00
Total estimate: $486.00
"""
write_case("bk-06-moreau", """
# bk-06 Moreau (before filing, near miss, duplicate, extra paper)

Synthetic. One person, married, spouse not filing. Target filing date January 8, 2027.

What is planted:
- The pay stubs are her spouse's, not hers (I8 near miss). Her own pay is only seen as payroll deposits.
- The October bank statement is uploaded twice. November is missing.
- A car repair estimate nobody asked for.
- An earlier Chapter 7 with a discharge on September 5, 2017 (TR6). It is less than 8 years before the
  target filing date; the platform pack states the fact and leaves the timing rule to the attorney.
- A business loan with a personal guarantee from a closed shop (TR7).
- Not in the file: photo ID, proof of SSN, papers from the earlier case.
""", "Bankruptcy intake for Claire Moreau. Credit cards, a car loan and a loan from her closed craft shop. Target filing date January 8, 2027.", mo, {
    "stage": "PREFILING",
    "chapterRecorded": False,
    "checks": {
        "TR1": ["SHOWN"], "TR2": ["SHOWN"], "TR6": ["SHOWN"], "TR7": ["SHOWN", "PARTLY_SHOWN"],
        "I1": ["SHOWN"], "I3": ["SHOWN"], "I6": ["SHOWN"], "I8": ["NOT_SHOWN", "CONFLICT", "PARTLY_SHOWN"],
        "I9": ["NOT_SHOWN"]
    },
    "missingDocuments": ["pay-stubs-6mo", "photo-id", "ssn-proof", "prior-bankruptcy-papers"],
    "allowedExtraMissing": ["bank-statements-recent", "engagement-letter", "creditor-statements", "creditor-list-client",
                            "account-list", "loan-and-security-docs", "asset-inventory", "means-test-income",
                            "lease-current", "bank-statements-90d"],
    "mustNotBeMissing": ["counseling-certificate", "tax-returns-2y", "credit-report"],
    "timeline": [
        {"date": "2017-09-05", "file": "05_credit_report.pdf", "page": 1, "quoteFragment": "discharged September 5, 2017"},
        {"date": "2026-11-25", "file": "06_counseling_certificate.pdf", "page": 1, "quoteFragment": "on November 25, 2026"},
        {"date": "2027-01-08", "file": "01_questionnaire.pdf", "page": 1, "quoteFragment": "January 8, 2027"}
    ],
    "calculations": {},
    "conflicts": [],
    "duplicates": [["03_bank_statement_october.pdf", "04_bank_statement_october_copy.pdf"]],
    "customerReportMustNot": NO_CHAPTER
})
print("ok")
