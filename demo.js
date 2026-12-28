// Synthetic survey, independent of the local development corpus.
const sampleFiles = [
  {
    key: 'D01',
    file: 'sample.xml',
    xml: `<article><front><article-meta><title-group><article-title>Learning spaces and library use in a student survey · 模拟论文</article-title></title-group>
<abstract><p>Out of 500 students invited, 450 responded. The response rate was 90.0% (450/500).</p>
<p>Of those surveyed, 60 (40.0%) students did not always use the library in the new building. Laptop ownership was 68.0% (70/100). Satisfaction reached 86.2% (95% CI 81–90).</p></abstract>
</article-meta></front>
<body><sec><title>Survey results</title><p>Out of the 500 students invited, 450 responded for a response rate of 90.0%.</p>
<table-wrap id="T1"><label>Table 1</label><caption><p>Student responses by survey item</p></caption><table>
<thead><tr><th>Question</th><th>Frequency</th><th>Percent</th></tr></thead><tbody>
<tr><td colspan="3">Visit to the new building (n = 200)</td></tr>
<tr><td>Yes</td><td>80</td><td>40.0</td></tr>
<tr><td>No</td><td>120</td><td>60.0</td></tr>
<tr><td colspan="3">Library use on weekdays (n = 150)</td></tr>
<tr><td>Never</td><td>20</td><td>13.3</td></tr>
<tr><td>Sometimes</td><td>40</td><td>26.7</td></tr>
<tr><td>Always</td><td>90</td><td>60.0</td></tr>
<tr><td colspan="3">Laptop ownership (n = 100)</td></tr>
<tr><td>Yes</td><td>70</td><td>70.0</td></tr>
<tr><td>No</td><td>30</td><td>30.0</td></tr>
</tbody></table></table-wrap></sec></body></article>`,
  },
];
