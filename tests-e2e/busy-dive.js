// Plongée chargée, partagée par les captures, les mesures et les tests tablette.

const pad = (n) => String(n).padStart(2, '0');
const ago = (min) => {
  const t = new Date(Date.now() - min * 60_000);
  return `${pad(t.getHours())}:${pad(t.getMinutes())}`;
};

// Six palanquées : deux sorties, deux à l'eau (dont une en dépassement), deux en surface.
function busyDive(base) {
  const teams = [
    ['d-gp', 'd-n2'],
    ['d-e2', 'd-n3', 'd-n1'],
    ['d-dp', 'd-pe1', 'd-pe2', 'd-pe3'],
    ['d-gp', 'd-pe4', 'd-pe5'],
    ['d-n3', 'd-n2'],
    ['d-e2', 'd-n1', 'd-pe1', 'd-pe2'],
  ];
  const palanquees = teams.map((ids, i) => ({
    ...base.palanquees[0],
    id: `p${i + 1}`,
    nom: `Palanquée ${i + 1}`,
    profMax: 20 + i * 4,
    dtr: 3 + i,
    membres: ids.map((diverId, k) => ({ diverId, aptitude: k === 0 ? 'GP' : 'PE40' })),
  }));
  return {
    ...base,
    palanquees,
    answers: { ...base.answers, site_nom: 'Six palanquées' },
    render_state: {
      ...base.render_state,
      heuresDebut: { p1: ago(58), p2: ago(55), p3: ago(47), p4: ago(21) },
      heuresFin: { p1: ago(18), p2: ago(16) },
      realises: {
        p1: { duree: '40', profMax: '19', dtr: '3' },
        p2: { duree: '39', profMax: '23', dtr: '4' },
      },
    },
  };
}

module.exports = { busyDive };
