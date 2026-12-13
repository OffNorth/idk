#!/usr/bin/env python3
"""
Génère docs/strategies-par-compte.pdf : toutes les stratégies du bot, compte par compte (configuration en cours).
Usage :
    STRATEGY_LANG=fr node scripts/accounts-export.js /tmp/strat-acct.json
    python3 scripts/accounts-pdf.py /tmp/strat-acct.json [mc-index.json]
"""
import datetime, json, sys, os
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

pdfmetrics.registerFont(TTFont('DV', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
pdfmetrics.registerFont(TTFont('DVB', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'))

d = json.load(open(sys.argv[1]))
mc = {}
if len(sys.argv) > 2 and os.path.exists(sys.argv[2]):
    mc = {a['id']: a['med'] for a in json.load(open(sys.argv[2]))['accounts']}
OUT = os.path.join(os.path.dirname(__file__), '..', 'docs', 'strategies-par-compte.pdf')

MK = {'nas100': 'Nasdaq', 'gold': 'Or', 'spx': 'S&P 500', 'silver': 'Argent', 'russell': 'Russell 2000', 'eurusd': 'EUR/USD',
      'dow': 'Dow Jones', 'tlt': 'TLT (oblig. US)', 'pltr': 'Palantir', 'googl': 'Alphabet', 'lly': 'Eli Lilly', 'ba': 'Boeing',
      'tsla': 'Tesla', 'btc': 'Bitcoin', 'eth': 'Ether', 'nasx': 'Nasdaq 24 h'}
TF = {'5m': 'intraday 5 min', '15m': 'intraday 15 min', '4h': '4 heures', '1d': 'journalière'}
FIX = {'x_brk4h': ('Crypto : cassure 4 h avec volume et delta', ''), 'x_vp1x': ('Nasdaq : accumulation de volume hors séance de New York', '')}
ORDER = list(MK)

INK, MUT, LINE, HEAD, ACC = colors.HexColor('#1b232c'), colors.HexColor('#5d6976'), colors.HexColor('#d9dee4'), colors.HexColor('#eef1f4'), colors.HexColor('#6e45c9')
st = lambda n, **k: ParagraphStyle(n, fontName=k.pop('f', 'DV'), fontSize=k.pop('s', 8), leading=k.pop('l', None) or k.get('fontSize', 8) * 1.25, textColor=k.pop('c', INK), **k)
H1, H2, P, SM, TH, TD, TDB = st('h1', f='DVB', s=18, l=22), st('h2', f='DVB', s=12, l=15, spaceBefore=6, spaceAfter=4), st('p', s=9, l=12), st('sm', s=7.5, l=9.5, c=MUT), st('th', f='DVB', s=7, l=8.5), st('td', s=7, l=8.6), st('tdb', f='DVB', s=7, l=8.6)
money = lambda v: ('−' if v < 0 else '') + f"{abs(v):,.0f}".replace(',', ' ') + ' $'
esc = lambda t: (t or '').replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')

groups, rows = d['groups'], d['rows']
rows.sort(key=lambda r: (ORDER.index(r['m']) if r['m'] in ORDER else 99, r['tf'] != '5m' and r['tf'] != '15m', r['id']))
for r in rows:
    if r['id'] in FIX and r['name'].startswith('Crypto:') or r['id'] == 'x_vp1x':
        r['name'] = FIX[r['id']][0]

def tstyle(extra=()):
    return TableStyle([('FONT', (0, 0), (-1, -1), 'DV', 7), ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('BACKGROUND', (0, 0), (-1, 0), HEAD),
                       ('LINEBELOW', (0, 0), (-1, -1), 0.3, LINE), ('TOPPADDING', (0, 0), (-1, -1), 2), ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
                       ('LEFTPADDING', (0, 0), (-1, -1), 3), ('RIGHTPADDING', (0, 0), (-1, -1), 3), *extra])

story = [Paragraph('Stratégies du bot, compte par compte', H1), Spacer(1, 3),
         Paragraph(f"Configuration en service (bot v6.65) · généré le {datetime.date.today().strftime('%d/%m/%Y')} · {len(rows)} stratégies × marchés, {sum(len(g['accts']) for g in groups)} comptes de trading", SM), Spacer(1, 8),
         Paragraph("Les comptes qui tradent exactement la même liste sont regroupés dans une colonne. Dans le tableau croisé, ✓ veut dire que le compte suit la stratégie ; "
                   "« 1 R » ou « 0,75 R » veut dire qu'il la suit avec un objectif de gain différent (gain pris à 1 × ou 0,75 × le risque). "
                   "Le feu vert (filtre IA) et les règles de chaque prop firm s'ajoutent ensuite : une stratégie listée ne trade pas forcément à chaque signal.", P), Spacer(1, 8),
         Paragraph('Les groupes de comptes', H2)]
hdr = [Paragraph(x, TH) for x in ['Col.', 'Comptes', 'Prop firm', 'Stratégies', 'Gain net médian simulé (1 an, par compte)']]
data = [hdr]
for i, g in enumerate(groups):
    firms = sorted({a['firm'] or '' for a in g['accts']})
    meds = ' · '.join(f"{a['label'].replace(' 50K', '')} {money(mc[a['id']])}" for a in g['accts'] if a['id'] in mc) or '—'
    data.append([Paragraph(f'<b>{i + 1}</b>', TD), Paragraph(esc(' · '.join(a['label'] for a in g['accts'])), TD), Paragraph(esc(', '.join(firms)), TD), Paragraph(str(g['n']), TD), Paragraph(esc(meds), TD)])
data.append([Paragraph('<b>C</b>', TD), Paragraph('CFT Break 50K · évaluation et compte financé (crypto)', TD), Paragraph('Crypto Fund Trader', TD), Paragraph('2', TD), Paragraph('— (simulation séparée)', TD)])
story += [Table(data, colWidths=[12 * mm, 92 * mm, 38 * mm, 18 * mm, 107 * mm], repeatRows=1, style=tstyle()), Spacer(1, 6),
          Paragraph("Gain net médian : simulation Monte Carlo d'un an (1 000 parcours, jours de trades réels tirés au hasard, après frais d'évaluation). "
                    "Ce n'est pas une prévision. Le compte FTMO (colonnes 1 et 2) n'est pas dans cette simulation.", SM), PageBreak()]

# Tableau croisé
story.append(Paragraph('Tableau croisé : quelles stratégies sur quel compte', H2))
ng = len(groups)
hdr = [Paragraph(x, TH) for x in ['Marché', 'Stratégie', 'Type']] + [Paragraph(f'<para alignment="center">{i + 1}</para>', TH) for i in range(ng)] + [Paragraph('<para alignment="center">Nb</para>', TH)]
data = [hdr]
ex = []
prev = None
for r in rows:
    cells = [r['cells'].get(str(i), '') for i in range(ng)]
    n = sum(1 for c in cells if c)
    data.append([Paragraph(esc(MK.get(r['m'], r['m'])) if r['m'] != prev else '', TDB), Paragraph(f"<b>{esc(r['id'])}</b><br/><font color='#5d6976' size='6'>{esc(r['name'])}</font>", TD),
                 Paragraph(esc(TF.get(r['tf'], r['tf'])), TD)] + [Paragraph(f'<para alignment="center">{esc(c)}</para>', TD) for c in cells] + [Paragraph(f'<para alignment="center">{n}</para>', TD)])
    if r['m'] != prev and prev is not None:
        ex.append(('LINEABOVE', (0, len(data) - 1), (-1, len(data) - 1), 0.8, MUT))
    prev = r['m']
for i in range(ng):
    ex.append(('BACKGROUND', (3 + i, 1), (3 + i, -1), colors.HexColor('#f7f5fd') if i % 2 else colors.white))
W = 277 * mm
cw = [22 * mm, 108 * mm, 22 * mm] + [(W - 160 * mm) / ng] * ng + [8 * mm]
story += [Table(data, colWidths=cw, repeatRows=1, style=tstyle(ex)), Spacer(1, 4),
          Paragraph('Colonnes : ' + ' · '.join(f"<b>{i + 1}</b> {esc(' / '.join(a['label'].replace(' 50K', '') for a in g['accts']))}" for i, g in enumerate(groups)), SM), PageBreak()]

# Description
story.append(Paragraph('Ce que fait chaque stratégie', H2))
data = [[Paragraph(x, TH) for x in ['Marché', 'Stratégie', 'Type', 'Règle (entrée, stop, sortie)', 'Comptes']]]
for r in rows:
    accts = ', '.join(str(int(i) + 1) for i in sorted(r['cells'], key=int))
    data.append([Paragraph(esc(MK.get(r['m'], r['m'])), TD), Paragraph(f"<b>{esc(r['id'])}</b><br/>{esc(r['name'])}", TD), Paragraph(esc(TF.get(r['tf'], r['tf'])), TD),
                 Paragraph(esc(r['desc']) or '—', TD), Paragraph(accts, TD)])
story += [Table(data, colWidths=[20 * mm, 62 * mm, 20 * mm, 155 * mm, 20 * mm], repeatRows=1, style=tstyle([('VALIGN', (0, 0), (-1, -1), 'TOP')])), Spacer(1, 10)]

story += [Paragraph('Comptes crypto CFT Break (colonne C)', H2),
          Table([[Paragraph(x, TH) for x in ['Stratégie', 'Type', 'Règle']],
                 [Paragraph('<b>cx_brk4h</b><br/>Cassure 4 h', TD), Paragraph('4 heures', TD), Paragraph("Cassure sur bougies de 4 h, à la hausse ou à la baisse ; stop à 2 ATR, stop suiveur à 5 ATR du meilleur cours, sortie au plus tard après 10 jours.", TD)],
                 [Paragraph('<b>cx_trend20</b><br/>Tendance journalière', TD), Paragraph('journalière', TD), Paragraph("Achat seulement, quand la tendance journalière passe à la hausse ; stop à 3 ATR, sortie quand la tendance se retourne ou après 90 jours.", TD)]],
                colWidths=[50 * mm, 25 * mm, 202 * mm], style=tstyle([('VALIGN', (0, 0), (-1, -1), 'TOP')])),
          Spacer(1, 4), Paragraph("Mêmes signaux et même feu vert que le compte crypto de 100 €, avec un risque fixe de 500 $ par trade (1 % de 50 000 $).", SM)]

def foot(c, doc):
    c.saveState(); c.setFont('DV', 7); c.setFillColor(MUT)
    c.drawString(10 * mm, 7 * mm, 'Stratégies du bot par compte · paper trading, pas un conseil en investissement')
    c.drawRightString(287 * mm, 7 * mm, f'page {doc.page}'); c.restoreState()

SimpleDocTemplate(OUT, pagesize=landscape(A4), leftMargin=10 * mm, rightMargin=10 * mm, topMargin=10 * mm, bottomMargin=12 * mm,
                  title='Stratégies du bot, compte par compte').build(story, onFirstPage=foot, onLaterPages=foot)
print(OUT)
