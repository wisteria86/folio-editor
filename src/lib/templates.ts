import type { PageSetup } from './page'

export interface Template {
  id: string
  name: string
  description: string
  html: string
  page?: Partial<PageSetup>
}

const today = () => new Date().toLocaleDateString(undefined, { dateStyle: 'long' })

export const TEMPLATES: () => Template[] = () => [
  {
    id: 'blank',
    name: 'Blank document',
    description: 'An empty A4 page.',
    html: '<p></p>',
  },
  {
    id: 'letter',
    name: 'Letter',
    description: 'A formal letter with your address, date and sign-off.',
    html: `
<p style="text-align: right">Your Name<br>Street Address<br>City, Postcode<br>email@example.com</p>
<p style="margin-top: 18pt">${today()}</p>
<p style="margin-top: 18pt">Recipient Name<br>Company<br>Street Address<br>City, Postcode</p>
<p style="margin-top: 18pt">Dear Recipient,</p>
<p>Write the reason for your letter in the first paragraph. Keep it to two or three sentences.</p>
<p>Use the middle paragraphs for details, and close with what you would like to happen next.</p>
<p style="margin-top: 18pt">Yours sincerely,</p>
<p style="margin-top: 30pt">Your Name</p>`,
  },
  {
    id: 'resume',
    name: 'Résumé',
    description: 'A clean one-page CV with experience, education and skills.',
    html: `
<h1 style="text-align: center; margin-bottom: 2pt">Your Name</h1>
<p style="text-align: center"><span style="color: #595959">City, Country · +00 000 000 000 · you@example.com · linkedin.com/in/you</span></p>
<h2>Profile</h2>
<p>Two sentences about who you are, what you are good at, and the kind of role you want next.</p>
<h2>Experience</h2>
<h3>Job Title — Company</h3>
<p><span style="color: #595959"><em>Month Year – Present · City</em></span></p>
<ul><li><p>An achievement with a number in it, such as “cut report time by 40%”.</p></li><li><p>Another result you are proud of.</p></li></ul>
<h3>Previous Job Title — Company</h3>
<p><span style="color: #595959"><em>Month Year – Month Year · City</em></span></p>
<ul><li><p>What you owned and what changed because of it.</p></li></ul>
<h2>Education</h2>
<p><strong>Degree, Subject</strong> — University, Year</p>
<h2>Skills</h2>
<p>Skill one · Skill two · Skill three · Languages</p>`,
    page: { marginCm: 1.9 },
  },
  {
    id: 'report',
    name: 'Report',
    description: 'Title page, contents, numbered sections and page numbers.',
    html: `
<h1 style="margin-top: 120pt; text-align: center">Report Title</h1>
<p style="text-align: center"><span style="font-size: 14pt; color: #595959">Subtitle or one-line summary</span></p>
<p style="text-align: center; margin-top: 24pt">Author Name · ${today()}</p>
<div data-page-break></div>
<div data-toc></div>
<div data-page-break></div>
<h1>1. Introduction</h1>
<p>State the question this report answers and why it matters.</p>
<h2>1.1 Background</h2>
<p>Give the reader the context they need.</p>
<h1>2. Findings</h1>
<p>Lead with the most important finding.</p>
<table><tbody><tr><th><p>Measure</p></th><th><p>Before</p></th><th><p>After</p></th></tr><tr><td><p>Example</p></td><td><p>10</p></td><td><p>14</p></td></tr></tbody></table>
<h1>3. Recommendations</h1>
<ol><li><p>First recommendation.</p></li><li><p>Second recommendation.</p></li></ol>`,
    page: { footer: { text: 'Page {page} of {pages}', align: 'center' }, header: { text: '{title}', align: 'right' }, differentFirst: true },
  },
  {
    id: 'meeting',
    name: 'Meeting notes',
    description: 'Attendees, agenda, decisions and a checklist of actions.',
    html: `
<h1>Meeting: Topic</h1>
<p><strong>Date:</strong> ${today()}<br><strong>Attendees:</strong> Name, Name, Name</p>
<h2>Agenda</h2>
<ol><li><p>First item</p></li><li><p>Second item</p></li></ol>
<h2>Notes</h2>
<p>What was discussed.</p>
<h2>Decisions</h2>
<ul><li><p>Decision and who made it.</p></li></ul>
<h2>Action items</h2>
<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Action — owner — due date</p></li><li data-type="taskItem" data-checked="false"><p>Action — owner — due date</p></li></ul>`,
  },
  {
    id: 'essay',
    name: 'Essay',
    description: 'Double-spaced, Times New Roman, with your name and page number in the header.',
    html: `
<p style="line-height: 2; margin-bottom: 0pt"><span style="font-family: &quot;Times New Roman&quot;, Times, serif; font-size: 12pt">Your Name</span></p>
<p style="line-height: 2; margin-bottom: 0pt"><span style="font-family: &quot;Times New Roman&quot;, Times, serif; font-size: 12pt">Instructor Name</span></p>
<p style="line-height: 2; margin-bottom: 0pt"><span style="font-family: &quot;Times New Roman&quot;, Times, serif; font-size: 12pt">Course</span></p>
<p style="line-height: 2; margin-bottom: 0pt"><span style="font-family: &quot;Times New Roman&quot;, Times, serif; font-size: 12pt">${today()}</span></p>
<p style="text-align: center; line-height: 2; margin-bottom: 0pt"><span style="font-family: &quot;Times New Roman&quot;, Times, serif; font-size: 12pt">Essay Title</span></p>
<p style="text-indent: 1.27cm; line-height: 2; margin-bottom: 0pt"><span style="font-family: &quot;Times New Roman&quot;, Times, serif; font-size: 12pt">Start your first paragraph here. Each paragraph begins with a half-inch indent.</span></p>`,
    page: { size: 'Letter', marginCm: 2.54, header: { text: 'Lastname {page}', align: 'right' } },
  },
  {
    id: 'memo',
    name: 'Memo',
    description: 'To, from, date and subject, then a short message.',
    html: `
<h1>Memo</h1>
<table data-borders="none"><tbody>
<tr><td><p><strong>To:</strong></p></td><td><p>Recipient</p></td></tr>
<tr><td><p><strong>From:</strong></p></td><td><p>Your Name</p></td></tr>
<tr><td><p><strong>Date:</strong></p></td><td><p>${today()}</p></td></tr>
<tr><td><p><strong>Subject:</strong></p></td><td><p>Subject line</p></td></tr>
</tbody></table>
<hr>
<p>Lead with the point of the memo in one sentence.</p>
<p>Add the details and the action you need from the reader.</p>`,
  },
]
