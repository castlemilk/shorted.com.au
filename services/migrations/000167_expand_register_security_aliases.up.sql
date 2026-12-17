-- Expanded curated aliases for register_security_aliases.
--
-- Extends 000097_seed_register_security_aliases with unambiguous, verified
-- manual mappings across major ASX ETFs, ASX LICs, ASX 100/200 everyday short
-- names / ticker shorthands / former names, and common nil/noise phrases.
--
-- EDITORIAL BAR (docs/influence-editorial-standards.md §2):
--   * Every row is an explicit, unambiguous human decision — never a fuzzy guess.
--   * Ordinary English / stopword tickers (ALL, HUB, ZIP, CAR, GOLD, FAIR, HACK,
--     QUAL, MOAT, CRED, BEN, MIN, DOW, LLC, SEVEN, SOL, SUN) are NOT seeded as
--     bare single-word aliases so they can never misfire on prose or ordinary
--     words; their unambiguous full or brand names are mapped instead.
--   * Bare 'ENDEAVOUR' is deliberately omitted to preserve the private-company
--     guard documented in aph_resolve.go ("Endeavour Pty Ltd" must not match EDV).
--   * Every alias_norm equals normalizeEntityName(alias_norm): uppercased,
--     non-alphanumerics collapsed to single spaces, trailing corporate suffixes
--     (LIMITED/LTD/GROUP/HOLDINGS/CORPORATION/PLC/TRUST/PTY/PROPRIETARY)
--     stripped twice. Verified by TestAliasMigration000167Normalized.
--   * Nil/noise phrases carry resolution = 'not_a_security' and stock_code = NULL.

INSERT INTO register_security_aliases
    (alias_norm, stock_code, alias_kind, display_name, resolution, note, curated_by)
VALUES
    -- -----------------------------------------------------------------------
    -- Major ASX ETFs (company-metadata stores abbreviated unit names that
    -- exact-normalised matching cannot reach from register spellings).
    -- -----------------------------------------------------------------------
    ('VANGUARD AUSTRALIAN SHARES INDEX ETF',                      'VAS',  'etf', 'Vanguard Australian Shares Index ETF',                      'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('VANGUARD MSCI INDEX INTERNATIONAL SHARES ETF',              'VGS',  'etf', 'Vanguard MSCI Index International Shares ETF',              'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('VANGUARD DIVERSIFIED HIGH GROWTH INDEX ETF',                'VDHG', 'etf', 'Vanguard Diversified High Growth Index ETF',                'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('ISHARES CORE S P ASX 200 ETF',                              'IOZ',  'etf', 'iShares Core S&P/ASX 200 ETF',                              'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('ISHARES S P 500 ETF',                                       'IVV',  'etf', 'iShares S&P 500 ETF',                                       'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('BETASHARES NASDAQ 100 ETF',                                 'NDQ',  'etf', 'BetaShares NASDAQ 100 ETF',                                 'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('BETASHARES AUSTRALIA 200 ETF',                              'A200', 'etf', 'BetaShares Australia 200 ETF',                              'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('SPDR S P ASX 200 FUND',                                     'STW',  'etf', 'SPDR S&P/ASX 200 Fund',                                     'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('VANGUARD AUSTRALIAN SHARES HIGH YIELD ETF',                 'VHY',  'etf', 'Vanguard Australian Shares High Yield ETF',                 'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('BETASHARES GLOBAL SHARES ETF',                              'BGBL', 'etf', 'BetaShares Global Shares ETF',                              'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('BETASHARES DIVERSIFIED ALL GROWTH ETF',                     'DHHF', 'etf', 'BetaShares Diversified All Growth ETF',                     'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('GLOBAL X PHYSICAL GOLD',                                    'GOLD', 'etf', 'Global X Physical Gold',                                    'resolved', 'Major ASX gold ETF full name (bare GOLD omitted).', 'seed_000167'),
    ('BETASHARES GLOBAL SUSTAINABILITY LEADERS ETF',              'ETHI', 'etf', 'BetaShares Global Sustainability Leaders ETF',              'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('BETASHARES AUSTRALIAN SUSTAINABILITY LEADERS ETF',          'FAIR', 'etf', 'BetaShares Australian Sustainability Leaders ETF',          'resolved', 'Major ASX ETF full name (bare FAIR omitted).', 'seed_000167'),
    ('BETASHARES GLOBAL CYBERSECURITY ETF',                       'HACK', 'etf', 'BetaShares Global Cybersecurity ETF',                       'resolved', 'Major ASX ETF full name (bare HACK omitted).', 'seed_000167'),
    ('VANECK MSCI INTERNATIONAL QUALITY ETF',                     'QUAL', 'etf', 'VanEck MSCI International Quality ETF',                     'resolved', 'Major ASX ETF full name (bare QUAL omitted).', 'seed_000167'),
    ('VANGUARD AUSTRALIAN FIXED INTEREST INDEX ETF',              'VAF',  'etf', 'Vanguard Australian Fixed Interest Index ETF',              'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('VANGUARD AUSTRALIAN GOVERNMENT BOND INDEX ETF',             'VGB',  'etf', 'Vanguard Australian Government Bond Index ETF',             'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('VANGUARD AUSTRALIAN PROPERTY SECURITIES INDEX ETF',         'VAP',  'etf', 'Vanguard Australian Property Securities Index ETF',         'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('VANGUARD FTSE EMERGING MARKETS SHARES ETF',                 'VGE',  'etf', 'Vanguard FTSE Emerging Markets Shares ETF',                 'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('VANGUARD ALL WORLD EX US SHARES INDEX ETF',                 'VEU',  'etf', 'Vanguard All-World ex-US Shares Index ETF',                 'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('VANGUARD US TOTAL MARKET SHARES INDEX ETF',                 'VTS',  'etf', 'Vanguard US Total Market Shares Index ETF',                 'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('VANECK MORNINGSTAR WIDE MOAT ETF',                          'MOAT', 'etf', 'VanEck Morningstar Wide Moat ETF',                          'resolved', 'Major ASX ETF full name (bare MOAT omitted).', 'seed_000167'),
    ('BETASHARES AUSTRALIAN HIGH INTEREST CASH ETF',              'AAA',  'etf', 'BetaShares Australian High Interest Cash ETF',              'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('BETASHARES AUSTRALIAN BANK SENIOR FLOATING RATE BOND ETF',  'QPON', 'etf', 'BetaShares Australian Bank Senior Floating Rate Bond ETF',  'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('BETASHARES AUSTRALIAN INVESTMENT GRADE CORPORATE BOND ETF', 'CRED', 'etf', 'BetaShares Australian Investment Grade Corporate Bond ETF', 'resolved', 'Major ASX ETF full name (bare CRED omitted).', 'seed_000167'),
    ('VANECK AUSTRALIAN EQUAL WEIGHT ETF',                        'MVW',  'etf', 'VanEck Australian Equal Weight ETF',                        'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('BETASHARES FTSE 100 ETF',                                   'F100', 'etf', 'BetaShares FTSE 100 ETF',                                   'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('ISHARES S P 500 AUD HEDGED ETF',                            'IHVV', 'etf', 'iShares S&P 500 (AUD Hedged) ETF',                          'resolved', 'Major ASX ETF full name.', 'seed_000167'),
    ('BETASHARES INDIA QUALITY ETF',                              'NDIA', 'etf', 'BetaShares India Quality ETF',                              'resolved', 'Major ASX ETF full name.', 'seed_000167'),

    -- -----------------------------------------------------------------------
    -- Major ASX LICs (Listed Investment Companies).
    -- -----------------------------------------------------------------------
    ('AUSTRALIAN FOUNDATION INVESTMENT COMPANY', 'AFI', 'lic', 'Australian Foundation Investment Company', 'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('AFIC',                                     'AFI', 'lic', 'Australian Foundation Investment Company', 'resolved', 'Everyday acronym for AFIC.', 'seed_000167'),
    ('ARGO INVESTMENTS',                         'ARG', 'lic', 'Argo Investments',                         'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('BKI INVESTMENT COMPANY',                   'BKI', 'lic', 'BKI Investment Company',                   'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('WAM CAPITAL',                              'WAM', 'lic', 'WAM Capital',                              'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('WAM LEADERS',                              'WLE', 'lic', 'WAM Leaders',                              'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('WAM RESEARCH',                             'WAX', 'lic', 'WAM Research',                             'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('WAM ACTIVE',                               'WAA', 'lic', 'WAM Active',                               'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('WAM MICROCAP',                             'WMI', 'lic', 'WAM Microcap',                             'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('WASHINGTON H SOUL PATTINSON',              'SOL', 'lic', 'Washington H. Soul Pattinson',             'resolved', 'Major ASX investment house full name (bare SOL omitted).', 'seed_000167'),
    ('DIVERSIFIED UNITED INVESTMENT',            'DUI', 'lic', 'Diversified United Investment',            'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('AUSTRALIAN UNITED INVESTMENT',             'AUI', 'lic', 'Australian United Investment',             'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('MIRRABOOKA INVESTMENTS',                   'MIR', 'lic', 'Mirrabooka Investments',                   'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('DJERRIWARRH INVESTMENTS',                  'DJW', 'lic', 'Djerriwarrh Investments',                  'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('CARLTON INVESTMENTS',                      'CIN', 'lic', 'Carlton Investments',                      'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('MFF CAPITAL INVESTMENTS',                  'MFF', 'lic', 'MFF Capital Investments',                  'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('PLATINUM CAPITAL',                         'PMC', 'lic', 'Platinum Capital',                         'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('PM CAPITAL GLOBAL OPPORTUNITIES FUND',     'PGF', 'lic', 'PM Capital Global Opportunities Fund',     'resolved', 'Major ASX LIC full name.', 'seed_000167'),
    ('PERPETUAL EQUITY INVESTMENT COMPANY',      'PIC', 'lic', 'Perpetual Equity Investment Company',      'resolved', 'Major ASX LIC full name.', 'seed_000167'),

    -- -----------------------------------------------------------------------
    -- Major ASX 100/200 everyday short names, ticker shorthands, and former names.
    -- -----------------------------------------------------------------------
    ('BHP',                            'BHP', 'equity', 'BHP Group',                       'resolved', 'Ticker shorthand / everyday short name.', 'seed_000167'),
    ('CSL',                            'CSL', 'equity', 'CSL',                             'resolved', 'Ticker shorthand / normalised name (000097 row carried LIMITED suffix).', 'seed_000167'),
    ('WDS',                            'WDS', 'equity', 'Woodside Energy Group',           'resolved', 'Ticker shorthand.', 'seed_000167'),
    ('WPL',                            'WDS', 'equity', 'Woodside Energy Group',           'resolved', 'Former ticker (Woodside Petroleum) written in 44P-47P registers.', 'seed_000167'),
    ('WOODSIDE',                       'WDS', 'equity', 'Woodside Energy Group',           'resolved', 'Everyday short name.', 'seed_000167'),
    ('WOODSIDE PETROLEUM',             'WDS', 'equity', 'Woodside Energy Group',           'resolved', 'Former registered name.', 'seed_000167'),
    ('ORIGIN ENERGY',                  'ORG', 'equity', 'Origin Energy',                   'resolved', 'Full everyday name (bare ORIGIN omitted).', 'seed_000167'),
    ('SANTOS',                         'STO', 'equity', 'Santos',                          'resolved', 'Everyday short name.', 'seed_000167'),
    ('AGL',                            'AGL', 'equity', 'AGL Energy',                      'resolved', 'Ticker shorthand / brand name.', 'seed_000167'),
    ('TRANSURBAN',                     'TCL', 'equity', 'Transurban Group',                'resolved', 'Everyday short name.', 'seed_000167'),
    ('BRAMBLES',                       'BXB', 'equity', 'Brambles',                        'resolved', 'Everyday short name.', 'seed_000167'),
    ('COCHLEAR',                       'COH', 'equity', 'Cochlear',                        'resolved', 'Everyday short name.', 'seed_000167'),
    ('SONIC HEALTHCARE',               'SHL', 'equity', 'Sonic Healthcare',                'resolved', 'Everyday short name.', 'seed_000167'),
    ('RAMSAY HEALTHCARE',              'RHC', 'equity', 'Ramsay Health Care',              'resolved', 'Common one-word spelling variant.', 'seed_000167'),
    ('RESMED',                         'RMD', 'equity', 'ResMed',                          'resolved', 'Everyday short name.', 'seed_000167'),
    ('XERO',                           'XRO', 'equity', 'Xero',                            'resolved', 'Everyday short name.', 'seed_000167'),
    ('WISETECH',                       'WTC', 'equity', 'WiseTech Global',                 'resolved', 'Everyday short name.', 'seed_000167'),
    ('COMPUTERSHARE',                  'CPU', 'equity', 'Computershare',                   'resolved', 'Everyday short name.', 'seed_000167'),
    ('ARISTOCRAT',                     'ALL', 'equity', 'Aristocrat Leisure',              'resolved', 'Everyday short name (bare ALL omitted as stopword).', 'seed_000167'),
    ('AMCOR',                          'AMC', 'equity', 'Amcor',                           'resolved', 'Everyday short name.', 'seed_000167'),
    ('GMG',                            'GMG', 'equity', 'Goodman Group',                   'resolved', 'Ticker shorthand (bare GOODMAN omitted to avoid surname Pty Ltd collision).', 'seed_000167'),
    ('SCENTRE',                        'SCG', 'equity', 'Scentre Group',                   'resolved', 'Everyday short name.', 'seed_000167'),
    ('STOCKLAND',                      'SGP', 'equity', 'Stockland',                       'resolved', 'Everyday short name.', 'seed_000167'),
    ('MIRVAC',                         'MGR', 'equity', 'Mirvac Group',                    'resolved', 'Everyday short name.', 'seed_000167'),
    ('DEXUS',                          'DXS', 'equity', 'Dexus',                           'resolved', 'Everyday short name.', 'seed_000167'),
    ('GPT',                            'GPT', 'equity', 'GPT Group',                       'resolved', 'Ticker shorthand / brand name.', 'seed_000167'),
    ('QBE',                            'QBE', 'equity', 'QBE Insurance Group',             'resolved', 'Ticker shorthand / brand name.', 'seed_000167'),
    ('IAG',                            'IAG', 'equity', 'Insurance Australia Group',       'resolved', 'Ticker shorthand / brand name.', 'seed_000167'),
    ('MEDIBANK',                       'MPL', 'equity', 'Medibank Private',                'resolved', 'Everyday short name.', 'seed_000167'),
    ('AMP',                            'AMP', 'equity', 'AMP',                             'resolved', 'Ticker shorthand / brand name.', 'seed_000167'),
    ('ASX',                            'ASX', 'equity', 'ASX',                             'resolved', 'Ticker shorthand / brand name.', 'seed_000167'),
    ('BENDIGO BANK',                   'BEN', 'equity', 'Bendigo and Adelaide Bank',       'resolved', 'Everyday brand name (bare BEN omitted).', 'seed_000167'),
    ('BOQ',                            'BOQ', 'equity', 'Bank of Queensland',              'resolved', 'Ticker shorthand / brand name.', 'seed_000167'),
    ('APA',                            'APA', 'equity', 'APA Group',                       'resolved', 'Ticker shorthand / brand name.', 'seed_000167'),
    ('FLIGHT CENTRE',                  'FLT', 'equity', 'Flight Centre Travel Group',      'resolved', 'Everyday short name.', 'seed_000167'),
    ('JB HI FI',                       'JBH', 'equity', 'JB Hi-Fi',                        'resolved', 'Normalised everyday short name.', 'seed_000167'),
    ('HARVEY NORMAN',                  'HVN', 'equity', 'Harvey Norman Holdings',          'resolved', 'Everyday short name.', 'seed_000167'),
    ('MYER',                           'MYR', 'equity', 'Myer Holdings',                   'resolved', 'Everyday short name.', 'seed_000167'),
    ('EDV',                            'EDV', 'equity', 'Endeavour Group',                 'resolved', 'Ticker shorthand (bare ENDEAVOUR omitted to protect Endeavour Pty Ltd).', 'seed_000167'),
    ('TREASURY WINE',                  'TWE', 'equity', 'Treasury Wine Estates',           'resolved', 'Everyday short name.', 'seed_000167'),
    ('MINERAL RESOURCES',              'MIN', 'equity', 'Mineral Resources',               'resolved', 'Full everyday name (bare MIN omitted).', 'seed_000167'),
    ('PILBARA MINERALS',               'PLS', 'equity', 'Pilbara Minerals',                'resolved', 'Everyday / former name for PLS.', 'seed_000167'),
    ('NORTHERN STAR',                  'NST', 'equity', 'Northern Star Resources',         'resolved', 'Everyday short name.', 'seed_000167'),
    ('EVOLUTION MINING',               'EVN', 'equity', 'Evolution Mining',                'resolved', 'Everyday short name.', 'seed_000167'),
    ('SOUTH32',                        'S32', 'equity', 'South32',                         'resolved', 'Everyday short name.', 'seed_000167'),
    ('SOUTH 32',                       'S32', 'equity', 'South32',                         'resolved', 'Spaced spelling variant.', 'seed_000167'),
    ('LYNAS',                          'LYC', 'equity', 'Lynas Rare Earths',               'resolved', 'Everyday short name.', 'seed_000167'),
    ('WHITEHAVEN COAL',                'WHC', 'equity', 'Whitehaven Coal',                 'resolved', 'Everyday short name.', 'seed_000167'),
    ('NEW HOPE COAL',                  'NHC', 'equity', 'New Hope Corporation',            'resolved', 'Everyday brand name.', 'seed_000167'),
    ('CLEANAWAY',                      'CWY', 'equity', 'Cleanaway Waste Management',      'resolved', 'Everyday short name.', 'seed_000167'),
    ('REA',                            'REA', 'equity', 'REA Group',                       'resolved', 'Ticker shorthand / brand name.', 'seed_000167'),
    ('CARSALES',                       'CAR', 'equity', 'CAR Group',                       'resolved', 'Former name / brand (bare CAR omitted as ordinary word).', 'seed_000167'),
    ('SEEK',                           'SEK', 'equity', 'SEEK',                            'resolved', 'Everyday short name.', 'seed_000167'),
    ('NEXTDC',                         'NXT', 'equity', 'NEXTDC',                          'resolved', 'Everyday short name.', 'seed_000167'),
    ('TECHNOLOGY ONE',                 'TNE', 'equity', 'TechnologyOne',                   'resolved', 'Spaced everyday name.', 'seed_000167'),
    ('REECE',                          'REH', 'equity', 'Reece',                           'resolved', 'Everyday short name.', 'seed_000167'),
    ('JAMES HARDIE',                   'JHX', 'equity', 'James Hardie Industries',         'resolved', 'Everyday short name.', 'seed_000167'),
    ('BLUESCOPE',                      'BSL', 'equity', 'BlueScope Steel',                 'resolved', 'Everyday short name.', 'seed_000167'),
    ('ORICA',                          'ORI', 'equity', 'Orica',                           'resolved', 'Everyday short name.', 'seed_000167'),
    ('DOWNER EDI',                     'DOW', 'equity', 'Downer EDI',                      'resolved', 'Full everyday name (bare DOW omitted).', 'seed_000167'),
    ('LENDLEASE',                      'LLC', 'equity', 'Lendlease Group',                 'resolved', 'Everyday short name (bare LLC omitted as corporate suffix).', 'seed_000167'),
    ('LEND LEASE',                     'LLC', 'equity', 'Lendlease Group',                 'resolved', 'Spaced spelling variant.', 'seed_000167'),
    ('SGH',                            'SGH', 'equity', 'SGH',                             'resolved', 'Ticker shorthand / name (bare SEVEN omitted as ambiguous with SWM).', 'seed_000167'),
    ('NINE ENTERTAINMENT',             'NEC', 'equity', 'Nine Entertainment Co.',          'resolved', 'Everyday short name.', 'seed_000167'),
    ('NEWS CORP',                      'NWS', 'equity', 'News Corporation',                'resolved', 'Everyday brand name.', 'seed_000167'),
    ('TABCORP',                        'TAH', 'equity', 'Tabcorp Holdings',                'resolved', 'Everyday short name.', 'seed_000167'),
    ('THE LOTTERY',                    'TLC', 'equity', 'The Lottery Corporation',         'resolved', 'Normalised output of "The Lottery Corporation".', 'seed_000167'),
    ('DOMINOS',                        'DMP', 'equity', 'Domino''s Pizza Enterprises',     'resolved', 'Everyday short name.', 'seed_000167'),
    ('SUPER RETAIL',                   'SUL', 'equity', 'Super Retail Group',              'resolved', 'Everyday short name.', 'seed_000167'),
    ('PREMIER INVESTMENTS',            'PMV', 'equity', 'Premier Investments',             'resolved', 'Everyday short name.', 'seed_000167'),
    ('TPG',                            'TPG', 'equity', 'TPG Telecom',                     'resolved', 'Ticker shorthand / brand name.', 'seed_000167'),
    ('STEADFAST',                      'SDF', 'equity', 'Steadfast Group',                 'resolved', 'Everyday short name.', 'seed_000167'),
    ('CHALLENGER',                     'CGF', 'equity', 'Challenger',                      'resolved', 'Everyday short name.', 'seed_000167'),
    ('PERPETUAL',                      'PPT', 'equity', 'Perpetual',                       'resolved', 'Everyday short name.', 'seed_000167'),
    ('HUB24',                          'HUB', 'equity', 'HUB24',                           'resolved', 'Company name (bare HUB omitted as stopword).', 'seed_000167'),
    ('NETWEALTH',                      'NWL', 'equity', 'Netwealth Group',                 'resolved', 'Everyday short name.', 'seed_000167'),
    ('MAGELLAN FINANCIAL',             'MFG', 'equity', 'Magellan Financial Group',        'resolved', 'Everyday short name.', 'seed_000167'),
    ('PINNACLE INVESTMENT MANAGEMENT', 'PNI', 'equity', 'Pinnacle Investment Management',  'resolved', 'Full everyday name.', 'seed_000167'),
    ('INSIGNIA FINANCIAL',             'IFL', 'equity', 'Insignia Financial',              'resolved', 'Registered name.', 'seed_000167'),
    ('IOOF',                           'IFL', 'equity', 'Insignia Financial',              'resolved', 'Former registered name (IOOF Holdings).', 'seed_000167'),
    ('ZIP CO',                         'ZIP', 'equity', 'Zip Co',                          'resolved', 'Company name (bare ZIP omitted as stopword).', 'seed_000167'),
    ('TLS',                            'TLS', 'equity', 'Telstra Group',                   'resolved', 'Ticker shorthand.', 'seed_000167'),
    ('TELSTRA',                        'TLS', 'equity', 'Telstra Group',                   'resolved', 'Everyday short name / normalised output of "Telstra Corporation".', 'seed_000167'),
    ('FMG',                            'FMG', 'equity', 'Fortescue',                       'resolved', 'Ticker shorthand.', 'seed_000167'),
    ('FORTESCUE',                      'FMG', 'equity', 'Fortescue',                       'resolved', 'Current name / everyday short name.', 'seed_000167'),
    ('QAN',                            'QAN', 'equity', 'Qantas Airways',                  'resolved', 'Ticker shorthand.', 'seed_000167'),
    ('WOW',                            'WOW', 'equity', 'Woolworths Group',                'resolved', 'Ticker shorthand.', 'seed_000167'),
    ('COL',                            'COL', 'equity', 'Coles Group',                     'resolved', 'Ticker shorthand.', 'seed_000167'),
    ('WES',                            'WES', 'equity', 'Wesfarmers',                      'resolved', 'Ticker shorthand.', 'seed_000167'),
    ('MQG',                            'MQG', 'equity', 'Macquarie Group',                 'resolved', 'Ticker shorthand.', 'seed_000167'),
    ('SUNCORP METWAY',                 'SUN', 'equity', 'Suncorp Group',                   'resolved', 'Former registered name.', 'seed_000167'),

    -- -----------------------------------------------------------------------
    -- Additional nil / noise phrases written into shareholding cells.
    -- -----------------------------------------------------------------------
    ('NOT APPLICABLE',            NULL, 'noise', '', 'not_a_security', 'Nil declaration.', 'seed_000167'),
    ('N A',                       NULL, 'noise', '', 'not_a_security', 'Normalised "N/A" nil declaration.', 'seed_000167'),
    ('NA',                        NULL, 'noise', '', 'not_a_security', 'Nil declaration.', 'seed_000167'),
    ('NIL',                       NULL, 'noise', '', 'not_a_security', 'Nil declaration.', 'seed_000167'),
    ('NO SHARES',                 NULL, 'noise', '', 'not_a_security', 'Nil declaration.', 'seed_000167'),
    ('NONE HELD',                 NULL, 'noise', '', 'not_a_security', 'Nil declaration.', 'seed_000167'),
    ('REFER ATTACHED',            NULL, 'noise', '', 'not_a_security', 'Cross-reference, not a security.', 'seed_000167'),
    ('AS PER PREVIOUS STATEMENT', NULL, 'noise', '', 'not_a_security', 'Cross-reference, not a security.', 'seed_000167')
ON CONFLICT (alias_norm) DO NOTHING;
