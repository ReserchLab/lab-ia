let MOTORES = [
      {
        id: "lab-rapido",
        nombre: "Lab Rápido",
        icono: "⚡",
        resumen: "Responde al instante. Para preguntas del día a día, redactar y traducir.",
        modo: "chat",
        tarea: "rapido"
      },
      {
        id: "lab-profundo",
        nombre: "Lab Profundo",
        icono: "∑",
        resumen: "Piensa paso a paso antes de responder. Matemáticas, estadística, código y revisiones.",
        modo: "chat",
        tarea: "razonamiento"
      },
      {
        id: "lab-ciencia",
        nombre: "Lab Investigación",
        icono: "⌕",
        resumen: "Busca en PubMed, Europe PMC, arXiv y la web, y responde con citas verificadas.",
        modo: "investigar",
        tarea: "investigar"
      }
    ];

let MOTOR_POR_DEFECTO = "lab-rapido";

let motorDe = (id) => MOTORES.find((m2) => m2.id === id) || null;

export { MOTORES, MOTOR_POR_DEFECTO, motorDe };
