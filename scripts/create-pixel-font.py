"""Build CodeArena Display, an original compact 5x7 outline pixel font."""
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from pathlib import Path
patterns = {
'A':'01110/11011/11011/11111/11011/11011/11011',
'B':'11110/11011/11011/11110/11011/11011/11110',
'C':'01111/11000/11000/11000/11000/11000/01111',
'D':'11110/11011/11011/11011/11011/11011/11110',
'E':'11111/11000/11000/11110/11000/11000/11111',
'F':'11111/11000/11000/11110/11000/11000/11000',
'G':'01111/11000/11000/11011/11011/11011/01111',
'H':'11011/11011/11011/11111/11011/11011/11011',
'I':'11111/00100/00100/00100/00100/00100/11111',
'J':'00111/00011/00011/00011/11011/11011/01110',
'K':'11011/11011/11110/11100/11110/11011/11011',
'L':'11000/11000/11000/11000/11000/11000/11111',
'M':'10001/11011/11111/10101/10001/10001/10001',
'N':'10011/11011/11011/11111/11011/11011/11001',
'O':'01110/11011/11011/11011/11011/11011/01110',
'P':'11110/11011/11011/11110/11000/11000/11000',
'Q':'01110/11011/11011/11011/11011/11110/01101',
'R':'11110/11011/11011/11110/11100/11010/11011',
'S':'01111/11000/11000/01110/00011/00011/11110',
'T':'11111/00100/00100/00100/00100/00100/00100',
'U':'11011/11011/11011/11011/11011/11011/01110',
'V':'11011/11011/11011/11011/11011/01010/00100',
'W':'10001/10001/10001/10101/11111/11011/10001',
'X':'11011/11011/01010/00100/01010/11011/11011',
'Y':'11011/11011/01010/00100/00100/00100/00100',
'Z':'11111/00011/00110/01100/11000/11000/11111',
'0':'01110/11011/11011/11011/11011/11011/01110',
'1':'00100/01100/00100/00100/00100/00100/01110',
'2':'01110/11011/00011/00110/01100/11000/11111',
'3':'11110/00011/00011/01110/00011/00011/11110',
'4':'11011/11011/11011/11111/00011/00011/00011',
'5':'11111/11000/11000/11110/00011/00011/11110',
'6':'01111/11000/11000/11110/11011/11011/01110',
'7':'11111/00011/00011/00110/01100/01100/01100',
'8':'01110/11011/11011/01110/11011/11011/01110',
'9':'01110/11011/11011/01111/00011/00011/11110',
'.':'00000/00000/00000/00000/00000/00110/00110',
':':'00000/00110/00110/00000/00110/00110/00000',
'-':'00000/00000/00000/11111/00000/00000/00000',
'/':'00001/00011/00110/00100/01100/11000/10000',
'+':'00000/00100/00100/11111/00100/00100/00000',
'?':'01110/11011/00011/00110/00100/00000/00100',
'!':'00110/00110/00110/00110/00110/00000/00110',
'%':'11001/11011/00110/00100/01100/11011/10011',
'&':'01100/11010/11000/01101/11010/11001/01110',
' ':'00000/00000/00000/00000/00000/00000/00000',
}
units=1024
def glyph(pattern):
    pen=TTGlyphPen(None)
    scale=112
    for row,line in enumerate(pattern.split('/')):
        col=0
        while col<5:
            if line[col]=='0':
                col+=1
                continue
            start=col
            while col<5 and line[col]=='1': col+=1
            x0,x1=56+start*scale,56+col*scale
            y0,y1=96+(6-row)*scale,96+(7-row)*scale
            pen.moveTo((x0,y0));pen.lineTo((x0,y1));pen.lineTo((x1,y1));pen.lineTo((x1,y0));pen.closePath()
    return pen.glyph()
names={c:('space' if c==' ' else 'uni%04X'%ord(c)) for c in patterns}
order=['.notdef']+list(names.values())
cmap={ord(c):name for c,name in names.items()}
cmap.update({ord(c.lower()):names[c] for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'})
metrics={name:(672,0) for name in order};metrics['space']=(448,0)
glyphs={name:glyph(patterns[c]) for c,name in names.items()};glyphs['.notdef']=TTGlyphPen(None).glyph()
fb=FontBuilder(units,isTTF=True);fb.setupGlyphOrder(order);fb.setupCharacterMap(cmap)
fb.setupGlyf(glyphs);fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=992,descent=-96);fb.setupNameTable({'familyName':'CodeArena Display','styleName':'Regular','uniqueFontIdentifier':'CodeArenaDisplay1','fullName':'CodeArena Display Regular','psName':'CodeArenaDisplay-Regular','version':'Version 1.0'})
fb.setupOS2(sTypoAscender=992,sTypoDescender=-96,usWinAscent=992,usWinDescent=96);fb.setupPost();fb.setupMaxp()
fb.font.flavor='woff'
out=Path(__file__).resolve().parent.parent/'public/fonts/codearena-display.woff'
out.parent.mkdir(parents=True,exist_ok=True);fb.font.save(out)
print(out)
