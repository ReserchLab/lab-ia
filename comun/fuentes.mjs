import { red } from "./red.mjs";

async function europepmc(texto, n2) {
  const d2 = await red.pedir(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${q(texto)}&format=json&resultType=core&pageSize=${n2}`);
  return (d2.resultList?.result || []).map((r2) => ({
    titulo: corto(r2.title, 300),
    url: r2.doi ? `https://doi.org/${r2.doi}` : `https://europepmc.org/article/${r2.source}/${r2.id}`,
    doi: r2.doi,
    resumen: corto(r2.abstractText),
    detalle: [r2.authorString && corto(r2.authorString, 80), r2.journalInfo?.journal?.title || r2.bookOrReportDetails?.publisher || (r2.source === "PPR" ? "Preprint" : ""), r2.pubYear].filter(Boolean).join(" · ")
  }));
}

async function pubmed(texto, n2) {
  const busqueda = await red.pedir(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${q(texto)}&retmode=json&retmax=${n2}&sort=relevance`);
  const ids = busqueda.esearchresult?.idlist || [];
  if (!ids.length) return [];
  const datos = await red.pedir(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=${ids.join(",")}&retmode=xml`, "text");
  return datos.split("<PubmedArticle>").slice(1).map((a2) => {
    const pmid = xml(a2, "PMID");
    const resumen = [...a2.matchAll(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/g)].map((m2) => m2[1]).join(" ");
    return {
      titulo: corto(xml(a2, "ArticleTitle"), 300),
      url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      resumen: corto(resumen),
      detalle: [xml(a2, "Title"), xml(xml(a2, "PubDate"), "Year"), `PMID ${pmid}`].filter(Boolean).join(" · ")
    };
  });
}

async function ensayos(texto, n2) {
  const d2 = await red.pedir(`https://clinicaltrials.gov/api/v2/studies?query.term=${q(texto)}&pageSize=${n2}`);
  return (d2.studies || []).map((s2) => {
    const p2 = s2.protocolSection || {};
    const id = p2.identificationModule?.nctId;
    const intervenciones = (p2.armsInterventionsModule?.interventions || []).map((i2) => i2.name).slice(0, 4).join(", ");
    return {
      titulo: corto(p2.identificationModule?.briefTitle, 300),
      url: `https://clinicaltrials.gov/study/${id}`,
      resumen: corto(`${p2.descriptionModule?.briefSummary || ""} Condiciones: ${(p2.conditionsModule?.conditions || []).join(", ")}. Intervenciones: ${intervenciones}.`),
      detalle: [id, p2.statusModule?.overallStatus, (p2.designModule?.phases || []).join("/"), p2.sponsorCollaboratorsModule?.leadSponsor?.name].filter(Boolean).join(" · ")
    };
  });
}

async function uniprot(texto, n2) {
  const campos = "accession,protein_name,gene_names,organism_name,cc_function,length";
  const buscarU = (consulta) => red.pedir(`https://rest.uniprot.org/uniprotkb/search?query=${q(`(${consulta}) AND reviewed:true`)}&format=json&size=${n2}&fields=${campos}`);
  let d2 = /^[\w-]{2,15}$/.test(texto.trim()) ? await buscarU(`gene_exact:${texto.trim()}`).catch(() => ({ results: [] })) : { results: [] };
  if (d2.results?.length) d2.results.sort((a2, b2) => (b2.organism?.taxonId === 9606) - (a2.organism?.taxonId === 9606));
  else d2 = await buscarU(texto);
  return (d2.results || []).map((r2) => {
    const funcion = (r2.comments || []).filter((c2) => c2.commentType === "FUNCTION").flatMap((c2) => c2.texts || []).map((t2) => t2.value).join(" ");
    return {
      titulo: `${r2.proteinDescription?.recommendedName?.fullName?.value || r2.primaryAccession} (${r2.genes?.[0]?.geneName?.value || "—"})`,
      url: `https://www.uniprot.org/uniprotkb/${r2.primaryAccession}`,
      resumen: corto(funcion || "Sin descripción de función."),
      detalle: [r2.primaryAccession, r2.organism?.scientificName, r2.sequence?.length && `${r2.sequence.length} aa`].filter(Boolean).join(" · ")
    };
  });
}

async function gen(texto, n2) {
  const base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=gene&retmode=json";
  let ids = [];
  if (/^[\w-]{2,15}$/.test(texto.trim())) {
    const exacta = await red.pedir(`${base}&term=${q(`${texto.trim()}[sym] AND human[orgn]`)}&retmax=1`).catch(() => null);
    ids = exacta?.esearchresult?.idlist || [];
  }
  const busqueda = await red.pedir(`${base}&term=${q(`${texto} AND alive[prop]`)}&retmax=${n2}&sort=relevance`);
  ids = [...new Set([...ids, ...busqueda.esearchresult?.idlist || []])].slice(0, n2);
  if (!ids.length) return [];
  const d2 = await red.pedir(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=gene&id=${ids.join(",")}&retmode=json`);
  return ids.map((id) => d2.result?.[id]).filter(Boolean).map((g2) => ({
    titulo: `${g2.name} — ${g2.description}`,
    url: `https://www.ncbi.nlm.nih.gov/gene/${g2.uid}`,
    resumen: corto(g2.summary || "Sin resumen en NCBI Gene."),
    detalle: [g2.organism?.scientificname, g2.chromosome && `cromosoma ${g2.chromosome}`, `Gene ID ${g2.uid}`].filter(Boolean).join(" · ")
  }));
}

async function chembl(texto, n2) {
  const d2 = await red.pedir(`https://www.ebi.ac.uk/chembl/api/data/molecule/search.json?q=${q(texto)}&limit=${n2}`);
  return (d2.molecules || []).map((m2) => {
    const p2 = m2.molecule_properties || {};
    return {
      titulo: m2.pref_name || m2.molecule_chembl_id,
      url: `https://www.ebi.ac.uk/chembl/explore/compound/${m2.molecule_chembl_id}`,
      resumen: corto(`Fórmula ${p2.full_molformula || "—"}, PM ${p2.full_mwt || "—"}, AlogP ${p2.alogp ?? "—"}, fase clínica máxima ${m2.max_phase ?? "—"}. ${m2.indication_class ? "Clase: " + m2.indication_class + "." : ""} SMILES: ${m2.molecule_structures?.canonical_smiles || "—"}`),
      detalle: [m2.molecule_chembl_id, m2.molecule_type, m2.first_approval && `aprobado ${m2.first_approval}`].filter(Boolean).join(" · ")
    };
  });
}

async function pubchem(texto) {
  const nombre = q(texto.split(/[,;]/)[0].trim());
  const base = "https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name";
  const d2 = await red.pedir(`${base}/${nombre}/property/IUPACName,MolecularFormula,MolecularWeight,CanonicalSMILES,XLogP/JSON`);
  const p2 = d2.PropertyTable?.Properties?.[0];
  if (!p2) return [];
  let descripcion = "";
  try {
    const desc = await red.pedir(`${base}/${nombre}/description/JSON`);
    descripcion = (desc.InformationList?.Information || []).map((i2) => i2.Description).filter(Boolean)[0] || "";
  } catch {
  }
  return [{
    titulo: `${decodeURIComponent(nombre)} (CID ${p2.CID})`,
    url: `https://pubchem.ncbi.nlm.nih.gov/compound/${p2.CID}`,
    resumen: corto(`${descripcion} IUPAC: ${p2.IUPACName || "—"}. Fórmula ${p2.MolecularFormula}, PM ${p2.MolecularWeight}, XLogP ${p2.XLogP ?? "—"}. SMILES ${p2.CanonicalSMILES || p2.ConnectivitySMILES || "—"}`),
    detalle: "PubChem"
  }];
}

async function openalex(texto, n2) {
  const d2 = await red.pedir(`https://api.openalex.org/works?search=${q(texto)}&per-page=${n2}&mailto=lab@cardon.app`);
  return (d2.results || []).map((w2) => {
    let resumen = "";
    if (w2.abstract_inverted_index) {
      const palabras2 = [];
      for (const [p2, pos] of Object.entries(w2.abstract_inverted_index)) for (const i2 of pos) palabras2[i2] = p2;
      resumen = palabras2.join(" ");
    }
    return {
      titulo: corto(w2.title, 300),
      url: w2.doi || w2.id,
      doi: w2.doi ? w2.doi.replace("https://doi.org/", "") : void 0,
      resumen: corto(resumen || "Sin resumen disponible."),
      detalle: [w2.primary_location?.source?.display_name, w2.publication_year, `${w2.cited_by_count} citas`].filter(Boolean).join(" · ")
    };
  });
}

async function arxiv(texto, n2) {
  const d2 = await red.pedir(`https://export.arxiv.org/api/query?search_query=all:${q(texto)}&max_results=${n2}&sortBy=relevance`, "text");
  return d2.split("<entry>").slice(1).map((e2) => ({
    titulo: corto(xml(e2, "title"), 300),
    url: xml(e2, "id"),
    resumen: corto(xml(e2, "summary")),
    detalle: [[...e2.matchAll(/<name>([^<]+)<\/name>/g)].slice(0, 3).map((m2) => m2[1]).join(", "), xml(e2, "published").slice(0, 4), "arXiv"].filter(Boolean).join(" · ")
  }));
}

async function crossref(texto, n2) {
  const d2 = await red.pedir(`https://api.crossref.org/works?query=${q(texto)}&rows=${n2}&select=DOI,title,author,container-title,issued,abstract,type,is-referenced-by-count&mailto=lab@cardon.app`);
  return (d2.message?.items || []).map((w2) => ({
    titulo: corto((w2.title || [])[0] || w2.DOI, 300),
    url: `https://doi.org/${w2.DOI}`,
    resumen: corto(w2.abstract || "Registro de Crossref sin resumen."),
    detalle: [(w2.author || []).slice(0, 3).map((a2) => a2.family).filter(Boolean).join(", "), (w2["container-title"] || [])[0], w2.issued?.["date-parts"]?.[0]?.[0], `${w2["is-referenced-by-count"] ?? 0} citas`].filter(Boolean).join(" · "),
    doi: w2.DOI
  }));
}

async function semanticscholar(texto, n2) {
  const d2 = await red.pedir(`https://api.semanticscholar.org/graph/v1/paper/search?query=${q(texto)}&limit=${n2}&fields=title,abstract,year,venue,url,externalIds,citationCount,isOpenAccess,openAccessPdf,tldr`);
  return (d2.data || []).map((p2) => ({
    titulo: corto(p2.title, 300),
    url: p2.externalIds?.DOI ? `https://doi.org/${p2.externalIds.DOI}` : p2.url,
    resumen: corto(p2.abstract || p2.tldr?.text || "Sin resumen."),
    detalle: [p2.venue, p2.year, `${p2.citationCount ?? 0} citas`, p2.isOpenAccess ? "acceso abierto" : ""].filter(Boolean).join(" · "),
    doi: p2.externalIds?.DOI,
    pdf: p2.openAccessPdf?.url
  }));
}

function wikipedia(idioma) {
  return async (texto, n2) => {
    const d2 = await red.pedir(`https://${idioma}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${q(texto)}&gsrlimit=${Math.min(n2, 4)}&prop=extracts|info&exintro=1&explaintext=1&inprop=url&format=json&origin=*`);
    return Object.values(d2.query?.pages || {}).sort((a2, b2) => a2.index - b2.index).map((p2) => ({
      titulo: p2.title,
      url: p2.fullurl,
      resumen: corto(p2.extract),
      detalle: `Wikipedia (${idioma})`
    }));
  };
}

function web(gateway) {
  return async (texto, n2) => {
    let d2;
    try {
      d2 = await gateway.buscar(texto, n2);
    } catch (e2) {
      if (/no_search_keys|No search key configured/i.test(e2.message)) {
        throw new Error("buscador web no configurado");
      }
      throw e2;
    }
    return (d2.results || []).map((r2) => ({
      titulo: corto(r2.title, 300),
      url: r2.url,
      resumen: corto(r2.content || r2.snippet || r2.description),
      detalle: (() => {
        try {
          return new URL(r2.url).hostname.replace(/^www\./, "");
        } catch {
          return "web";
        }
      })()
    }));
  };
}

function catalogo(gateway) {
  return [
    { id: "web", nombre: "Web", area: "General", idioma: "es", buscar: web(gateway), consulta: (t2) => `https://duckduckgo.com/?q=${q(t2)}` },
    { id: "wikipedia", nombre: "Wikipedia", area: "General", idioma: "es", buscar: wikipedia("es"), consulta: (t2) => `https://es.wikipedia.org/w/index.php?search=${q(t2)}` },
    { id: "openalex", nombre: "OpenAlex", area: "Ciencia", idioma: "en", buscar: openalex, consulta: (t2) => `https://openalex.org/works?search=${q(t2)}` },
    { id: "semanticscholar", nombre: "Semantic Scholar", area: "Ciencia (citas, acceso abierto)", idioma: "en", buscar: semanticscholar, consulta: (t2) => `https://www.semanticscholar.org/search?q=${q(t2)}` },
    { id: "crossref", nombre: "Crossref", area: "Registro de DOI", idioma: "en", buscar: crossref, consulta: (t2) => `https://search.crossref.org/search/works?q=${q(t2)}&from_ui=yes` },
    { id: "europepmc", nombre: "Europe PMC", area: "Ciencias de la vida", idioma: "en", buscar: europepmc, consulta: (t2) => `https://europepmc.org/search?query=${q(t2)}` },
    { id: "pubmed", nombre: "PubMed", area: "Biomedicina", idioma: "en", buscar: pubmed, consulta: (t2) => `https://pubmed.ncbi.nlm.nih.gov/?term=${q(t2)}` },
    { id: "arxiv", nombre: "arXiv", area: "Física, matemáticas, IA", idioma: "en", buscar: arxiv, consulta: (t2) => `https://arxiv.org/search/?query=${q(t2)}&searchtype=all` },
    { id: "uniprot", nombre: "UniProt", area: "Proteínas", idioma: "en", entidad: true, buscar: uniprot, consulta: (t2) => `https://www.uniprot.org/uniprotkb?query=${q(t2)}` },
    { id: "gene", nombre: "NCBI Gene", area: "Genes", idioma: "en", entidad: true, buscar: gen, consulta: (t2) => `https://www.ncbi.nlm.nih.gov/gene/?term=${q(t2)}` },
    { id: "ensayos", nombre: "ClinicalTrials.gov", area: "Ensayos clínicos", idioma: "en", buscar: ensayos, consulta: (t2) => `https://clinicaltrials.gov/search?term=${q(t2)}` },
    { id: "chembl", nombre: "ChEMBL", area: "Fármacos y bioactividad", idioma: "en", entidad: true, buscar: chembl, consulta: (t2) => `https://www.ebi.ac.uk/chembl/explore/compounds/?search=${q(t2)}` },
    { id: "pubchem", nombre: "PubChem", area: "Química", idioma: "en", entidad: true, buscar: pubchem, consulta: (t2) => `https://pubchem.ncbi.nlm.nih.gov/#query=${q(t2)}` }
  ];
}

let q = encodeURIComponent;

let corto = (t2, n2 = 900) => {
      const s2 = String(t2 ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      return s2.length > n2 ? s2.slice(0, n2) + "…" : s2;
    };

let xml = (bloque, etiqueta) => {
      const m2 = bloque.match(new RegExp(`<${etiqueta}[^>]*>([\\s\\S]*?)</${etiqueta}>`));
      return m2 ? m2[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim() : "";
    };

let scholar = (t2) => `https://scholar.google.com/scholar?q=${q(t2)}`;

export { catalogo, scholar };
