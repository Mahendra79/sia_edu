// The /quantum/hdqs-engine/ page: what hdqs_engine is, how to install and use it, and where to learn more.
// Facts and code samples come from the sia-script package README on PyPI
// (https://pypi.org/project/sia-script/). Re-check them there when the package changes.
import { HDQS_ENGINE_PATH, HDQS_ENGINE_UPDATED, HUB_PATH, LESSONS, SITE_URL } from "./learn-seo.mjs";

const escapeHtml = (value) =>
  String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
const code = (text) => `<pre><code>${escapeHtml(text.trim())}</code></pre>`;

const lessonPath = (hash) => {
  const lesson = LESSONS.find((item) => item.hash === hash);
  if (!lesson) throw new Error(`hdqs-engine page links to an unknown lesson ${hash}`);
  return lesson.path;
};
const link = (hash, text) => `<a href="${lessonPath(hash)}">${escapeHtml(text)}</a>`;

// mainCourse: the flagship course as fetched from the database (title, path).
const faqFor = (mainCourse) => [
  {
    q: "What is hdqs_engine?",
    a: "hdqs_engine is the quantum simulator inside sia-script, the Python library of SIA Software Innovations. It is the file sia/hdqs_engine.py, and you use it through one import: from sia import hdqs.",
  },
  {
    q: "Is hdqs_engine open source?",
    a: "The simulator, sia/hdqs_engine.py, is released under the MIT License. The rest of sia-script is proprietary software of SIA Software Innovations Private Limited. The package's LICENSE.md has the full terms of both.",
  },
  {
    q: "Does hdqs_engine need an internet connection?",
    a: "No. The simulator runs entirely on your machine, and importing sia makes no network call. Only the separate HDQS server client contacts the HDQS server, and only when you create a client.",
  },
  {
    q: "Which Python versions does it support?",
    a: "sia-script requires Python 3.9 or newer. Install it with pip install sia-script.",
  },
  {
    q: "How many qubits can hdqs_engine simulate?",
    a: "Full statevector and density-matrix simulation grows exponentially with qubit count and uses a 1 GiB memory budget by default. Larger registers record their program instead of failing and can run on the stabilizer simulator (large Clifford-only circuits, such as a 200-qubit GHZ state) or the MPS simulator (low-entanglement circuits).",
  },
  {
    q: "Where can I learn quantum computing with HDQS?",
    a: `Start with SIA's free quantum computing lessons, then take the online course ${mainCourse.title}, which is delivered on the Hyper Dimensional Quantum System (HDQS) platform.`,
  },
];

export function buildHdqsEnginePage(mainCourse) {
  const FAQ = faqFor(mainCourse);
  const url = `${SITE_URL}${HDQS_ENGINE_PATH}`;
  const title = "hdqs_engine: SIA's Offline Quantum Simulator (sia-script)";
  const description =
    "hdqs_engine is the MIT-licensed offline quantum simulator in SIA's sia-script Python package. Install with pip, build circuits with from sia import hdqs, learn HDQS.";
  const organization = { "@type": "Organization", name: "SIA Software Innovations", url: SITE_URL, logo: `${SITE_URL}/sia-logo.png` };

  const software = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "hdqs_engine",
    alternateName: ["hdqs engine", "HDQS simulator", "sia-script"],
    description,
    url,
    applicationCategory: "DeveloperApplication",
    applicationSubCategory: "Quantum computing simulator",
    operatingSystem: "Windows, macOS, Linux",
    programmingLanguage: "Python",
    license: "https://opensource.org/licenses/MIT",
    downloadUrl: "https://pypi.org/project/sia-script/",
    installUrl: "https://pypi.org/project/sia-script/",
    offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
    author: organization,
    publisher: organization,
  };
  const faq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
  const breadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Learn Quantum", item: `${SITE_URL}${HUB_PATH}` },
      { "@type": "ListItem", position: 2, name: "hdqs_engine", item: url },
    ],
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="${url}">
  <link rel="icon" href="/favicon.ico">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="SIA Software Innovations">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${SITE_URL}/sia-logo.png">
  <meta property="article:modified_time" content="${HDQS_ENGINE_UPDATED}">
  <meta name="twitter:card" content="summary">
  <meta name="color-scheme" content="light dark">
  <script>try{if(localStorage.getItem('sia_edu_theme')==='dark')document.documentElement.classList.add('theme-dark')}catch(e){}</script>
  ${jsonLd(software)}
  ${jsonLd(faq)}
  ${jsonLd(breadcrumbs)}
  <link rel="stylesheet" href="/learn-quantum/sia-seo.css?v=${HDQS_ENGINE_UPDATED}">
</head>
<body class="hub hdqs-page">
  <header class="hub-top">
    <a class="hub-brand" href="/">SIA Education</a>
    <nav><a href="${HUB_PATH}">Quantum lessons</a> · <a href="${mainCourse.path}">Course</a></nav>
  </header>
  <main class="hub-main hdqs-main">
    <nav class="hdqs-crumbs" aria-label="Breadcrumb"><a href="${HUB_PATH}">Learn Quantum</a> / hdqs_engine</nav>
    <section class="hub-hero">
      <p class="hub-number">Quantum simulator · Python</p>
      <h1><code>hdqs_engine</code>: SIA's offline quantum simulator</h1>
      <p><strong>hdqs_engine</strong> is the quantum simulator inside <strong>sia-script</strong>, the Python library of SIA Software Innovations. It powers SIA's HDQS (Hyper Dimensional Quantum System) tools, runs entirely on your own machine, and is released under the MIT License.</p>
      ${code("pip install sia-script")}
    </section>

    <section class="hdqs-facts" aria-label="Quick facts">
      <dl>
        <div><dt>Package</dt><dd><a href="https://pypi.org/project/sia-script/" rel="noopener">sia-script on PyPI</a></dd></div>
        <div><dt>Import</dt><dd><code>from sia import hdqs</code></dd></div>
        <div><dt>Python</dt><dd>3.9 or newer</dd></div>
        <div><dt>Licence</dt><dd>MIT (<code>sia/hdqs_engine.py</code>)</dd></div>
        <div><dt>Network</dt><dd>None needed: runs offline</dd></div>
        <div><dt>Made by</dt><dd>SIA Software Innovations</dd></div>
      </dl>
    </section>

    <article class="hdqs-body">
      <h2>Install</h2>
      <p>The base install brings NumPy, Requests, Matplotlib and openqasm3, so figures, animations, worksheets and OpenQASM work straight away. Heavier features are optional extras:</p>
      ${code(`pip install sia-script              # simulator, visuals, OpenQASM 3
pip install "sia-script[torch]"     # trainable quantum layers, CUDA acceleration
pip install "sia-script[full]"      # torch and SciPy
pip install "sia-script[all]"       # everything, including Qiskit/Aer/PennyLane adapters`)}

      <h2>Your first circuit</h2>
      <p>Every gate returns the register, so circuits are short chains. This Bell-state circuit puts qubit 0 in superposition with a Hadamard gate, entangles it with qubit 1 using a CNOT, then samples 1,000 shots:</p>
      ${code(`from sia import hdqs

q = hdqs(2).h(0).cx(0, 1)
print(q.sample(1000))          # {'00': ~500, '11': ~500}`)}
      <p>A three-qubit GHZ state, with the amplitude table, counts, an expectation value and the circuit depth:</p>
      ${code(`from sia import hdqs

q = hdqs(3).h(0).cx(0, 1).cx(1, 2)          # GHZ state
q.show_state()                                    # amplitude table
print(q.sample(1000))                             # measurement counts
print(q.estimator("ZZI")["value"])                # <ZZI> = 1.0
print(q.resources()["depth"])                     # 3`)}
      <p>New to these ideas? Read ${link("#basics-2", "What is a qubit?")}, ${link("#gate-h", "the Hadamard gate")}, ${link("#gate-cnot", "the CNOT gate")} and ${link("#basics-4", "entanglement")} first. The full walkthrough is in ${link("#sia-doc-1", "Basic circuits in SIA Script")}.</p>

      <h2>Gates</h2>
      <p><code>h x y z s sdg t tdg rx ry rz p u3 cx cy cz cp crx cry crz swap ccx cswap mcx</code>, with <code>cnot</code> and <code>toffoli</code> as aliases, the <code>cx_chain()</code> ladder, plus <code>barrier</code>, <code>reset_qubit</code>, <code>measure</code> and custom <code>unitary</code>. See the ${link("#sia-doc-2", "SIA Script gate reference")}.</p>

      <h2>Simulation modes</h2>
      <div class="hdqs-table-wrap">
        <table>
          <thead><tr><th>Mode</th><th>Call</th><th>Use for</th></tr></thead>
          <tbody>
            <tr><td>Statevector</td><td><code>hdqs(n)</code> (default)</td><td>Exact pure-state simulation</td></tr>
            <tr><td>Density matrix</td><td><code>hdqs.dm(n)</code></td><td>Exact mixed states and noise</td></tr>
            <tr><td>Trajectory</td><td><code>q.run(mode="trajectory", noise=...)</code></td><td>Sampled noise at statevector memory cost</td></tr>
            <tr><td>Stabilizer</td><td><code>q.stabilizer()</code></td><td>Large Clifford-only circuits</td></tr>
            <tr><td>MPS</td><td><code>q.mps(max_bond_dim=...)</code></td><td>Low-entanglement circuits</td></tr>
          </tbody>
        </table>
      </div>
      <p>A register too large for a full state (above the 1 GiB default budget) records its program instead of failing, and can run on the stabilizer or MPS simulator:</p>
      ${code(`from sia import hdqs

print(hdqs(200).h(0).cx_chain().stabilizer().sample(5))       # 200-qubit GHZ
print(hdqs(40).h(0).cx_chain().mps().summary()["max_bond_dimension"])   # 2`)}
      <p>More in ${link("#sia-doc-12", "simulation modes")} and ${link("#sia-doc-11", "large registers")}.</p>

      <h2>Noise</h2>
      <p>Density-matrix mode supports CPTP-verified noise channels: bit flip, phase flip, depolarizing, amplitude damping, phase damping, generalized amplitude damping, thermal relaxation, coherent over-rotation, amplitude–phase coupling, correlated two-qubit noise and classical readout error.</p>
      ${code(`from sia import hdqs

q = hdqs.dm(2).h(0).cx(0, 1).depolarizing(0, 0.05).amplitude_damping(1, 0.1)
print(q.purity(), q.concurrence())

noisy = hdqs(2).h(0).cx(0, 1).with_noise("depolarizing", 0.01)   # replay with noise`)}
      <p>See ${link("#sia-doc-6", "noise models and error mitigation")}.</p>

      <h2>Algorithms and protocols</h2>
      ${code(`from sia import hdqs

print(hdqs.grover(3, ["101"])["best"])          # '101'
print(hdqs.simon("110")["recovered"])           # '110'
print(sorted(hdqs.shor_demo(15)["factors"]))    # [3, 5]
print(hdqs.teleport()["fidelity"])              # 1.0
print(hdqs.bb84(256, eavesdrop=True)["eavesdropping_suspected"])   # True`)}
      <p>Included: Deutsch, Deutsch–Jozsa, Bernstein–Vazirani, Grover, Simon, QFT, phase estimation, order finding and a small Shor demonstration, teleportation, superdense coding, VQE, QAOA, a repetition code, and the BB84, E91 and QSS protocols. Learn how they work in ${link("#algorithm-5", "Grover's algorithm")}, ${link("#algorithm-4", "Simon's algorithm")} and ${link("#application-1", "quantum cryptography and BB84")}, then run them with ${link("#sia-doc-13", "algorithms in SIA Script")} and ${link("#sia-doc-14", "communication protocols")}.</p>

      <h2>Programs, feed-forward and OpenQASM 3</h2>
      <p>The register remembers its own program, so the same object can be rerun, drawn, optimised, exported or undone. Mid-circuit measurement with <code>measure(qubit, key="m")</code> and conditional gates such as <code>if_x</code> are recorded too, so <code>run()</code>, <code>draw()</code> and <code>to_qasm3()</code> reproduce the program exactly.</p>
      ${code(`from sia import hdqs

q = hdqs(3).h(0).cx(0, 1).ry(2, 0.4)
print(q.run(500).counts)                               # rerun as a program
print(q.copy().compose(q.inverse()).probability_of("000"))   # undo: 1.0

ff = hdqs(2).h(0).measure(0, key="m").if_x("m", 1)    # mid-circuit feed-forward
print(ff.records, ff.run(1000).counts)`)}
      <p>Guides: ${link("#sia-doc-7", "replay, sweep and undo")}, ${link("#sia-doc-3", "measurement and feed-forward")}, ${link("#sia-doc-10", "OpenQASM 3")}.</p>

      <h2>Visuals, exports and teaching tools</h2>
      <p>sia-script also draws register states, generates step-by-step algorithm players, exports publication figures, LaTeX and 3D models, and builds worksheets and offline browser playgrounds, with maths and physics practice in English, Hindi and Telugu. See ${link("#sia-doc-16", "visualising quantum states")}, ${link("#sia-doc-17", "algorithm visuals")}, ${link("#sia-doc-18", "publication figures")}, ${link("#sia-doc-20", "3D models")}, ${link("#sia-doc-21", "lessons and worksheets")} and the ${link("#sia-doc-27", "interactive examples gallery")}.</p>

      <h2>hdqs_engine, Qiskit, Cirq and PennyLane</h2>
      <p>hdqs_engine is a self-contained simulator with a short, chainable API. If you also use other frameworks, <code>pip install "sia-script[all]"</code> adds Qiskit, Aer and PennyLane adapters. Compare the options in ${link("#framework-6", "Qiskit vs Cirq vs PennyLane vs Q#")} and ${link("#simulation-6", "quantum simulation frameworks")}, and see ${link("#sia-doc-24", "circuit conversion and interoperability")}.</p>

      <h2>Frequently asked questions</h2>
      <div class="hdqs-faq">
        ${FAQ.map(({ q, a }) => `<details><summary>${escapeHtml(q)}</summary><p>${escapeHtml(a)}</p></details>`).join("\n        ")}
      </div>
    </article>

    <aside class="sia-course-cta" aria-label="Quantum computing course">
      <p class="sia-course-kicker">Learn HDQS properly · Online quantum course</p>
      <p class="sia-course-title"><a href="${mainCourse.path}">${escapeHtml(mainCourse.title)}</a></p>
      <p>A programming-first quantum computing course from SIA Software Innovations, delivered on the Hyper Dimensional Quantum System (HDQS) platform: circuits, algorithms and hybrid optimisation.</p>
      <a class="sia-course-button" href="${mainCourse.path}">View the course</a>
    </aside>
  </main>
  <footer class="hub-footer">
    <p>© SIA Software Innovations Private Limited · <a href="${HUB_PATH}">Quantum lessons</a> · <a href="/">Courses</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p>
  </footer>
</body>
</html>
`;
}
