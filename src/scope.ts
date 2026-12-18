const documentation = [
  'Record the asset in the asset inventory.',
  'Describe how the asset is treated in the SSP.',
  'Show the asset in the assessment scope network diagram.',
];

export const scopeCategories = {
  cui: {
    name: 'Controlled Unclassified Information (CUI) Assets',
    in_scope: true,
    definition: 'Assets that process, store, or transmit CUI.',
    documentation,
    assessment: 'Prepare for assessment against all Level 2 security requirements.',
  },
  spa: {
    name: 'Security Protection Assets',
    in_scope: true,
    definition: 'Assets that provide security functions or capabilities to the assessment scope.',
    documentation,
    assessment: 'Prepare for assessment against Level 2 requirements relevant to the security capabilities provided.',
  },
  crma: {
    name: 'Contractor Risk Managed Assets',
    in_scope: true,
    definition: 'Assets capable of handling CUI but kept from doing so by security policies, procedures, and practices. Separation from CUI assets is optional.',
    documentation: [...documentation, 'Identify the contractor policy or procedure that governs the asset.'],
    assessment: 'Prepare for SSP review. If documentation or findings raise questions, the assessor may perform limited checks against CMMC requirements without materially increasing assessment duration or cost.',
  },
  specialized: {
    name: 'Specialized Assets',
    in_scope: true,
    definition: 'Assets capable of handling CUI that cannot be fully secured, such as shop-floor operational technology.',
    documentation: [...documentation, 'Show how contractor risk-based policies, procedures, and practices govern the asset.'],
    assessment: 'Review asset treatment in the SSP only.',
  },
  out_of_scope: {
    name: 'Out-of-Scope Assets',
    in_scope: false,
    definition: 'Assets unable to handle CUI that provide no protection to CUI assets and are physically or logically separated from them. This can include VDI-only endpoints restricted to keyboard, video, and mouse traffic.',
    documentation: ['Be ready to justify why the asset cannot handle CUI. Record the separation in the workspace.'],
    assessment: 'No assessment requirements.',
  },
};

export const specializedTypes = {
  ot: 'Operational Technology',
  iot: 'Internet of Things and Industrial Internet of Things',
  gfe: 'Government Furnished Equipment',
  ris: 'Restricted Information Systems',
  test_equipment: 'Test Equipment',
};

export const sspBoundaryObjective = '3.12.4[b]';

export const scopeGuide = {
  title: 'CMMC Level 2 Asset Categorization Guide',
  authority: '32 CFR § 170.19(c)(1), Table 3',
  source: 'https://www.ecfr.gov/current/title-32/subtitle-A/chapter-I/subchapter-G/part-170/subpart-D/section-170.19',
  categories: scopeCategories,
  specialized_types: specializedTypes,
  discovery_questions: [
    'Where does CUI enter, move through, and leave the business? Which people, facilities, systems, and providers handle it?',
    'Which assets provide security functions, and which capabilities does each provide to the assessment scope?',
    'What could handle CUI but is kept from doing so by policy? Which procedures and practices enforce that policy?',
    'Which assets cannot be fully secured? What subtype and contractor risk-based procedure apply to each?',
    'What makes each out-of-scope asset unable to handle CUI or protect CUI assets? How do you verify physical or logical separation?',
    'Where are asset treatment, the inventory, and the boundary diagram maintained? Which external services handle CUI or security protection data?',
  ],
};
