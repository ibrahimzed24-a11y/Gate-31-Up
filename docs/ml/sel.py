import csv,ast,re,random,json,collections
g={int(r['genre_id']):r for r in csv.DictReader(open('fma_metadata/genres.csv'))}
byname={r['title']:i for i,r in g.items()}
want={'house':'House','techno':'Techno','drum and bass':'Drum & Bass','dubstep':'Dubstep','hip-hop':'Hip-Hop','pop':'Pop','downtempo':'Downtempo','ambient':'Ambient Electronic','trip-hop':'Trip-Hop','minimal':'Minimal Electronic'}
def tier(l):
    s=l.lower()
    if not s.strip() or 'noncommercial' in s or 'non-commercial' in s or 'non commercial' in s: return 'NC'
    if re.search(r'no ?deriv',s): return 'ND'
    if s.startswith('attribution') or s.startswith('creative commons attribution') or 'cc0' in s or 'public domain' in s: return 'OK'
    return 'other'
rd=csv.reader(open('fma_metadata/tracks.csv'));h0=next(rd);h1=next(rd);next(rd)
ix={a+'.'+b:i for i,(a,b) in enumerate(zip(h0,h1))}
pool=collections.defaultdict(list)
for r in rd:
    if tier(r[ix['track.license']])!='OK': continue
    try: gs=ast.literal_eval(r[ix['track.genres']])
    except: continue
    if len({g[i]['top_level'] for i in gs if i in g})!=1: continue   # one top-level family only
    for k,n in want.items():
        if byname[n] in gs: pool[k].append(dict(id=int(r[0]),genre=k,fma_genre=n,license=r[ix['track.license']],title=r[ix['track.title']],artist=r[ix['artist.name']],url=r[ix['track.license']] and r[ix['track.url']] if 'track.url' in ix else ''))
random.seed(1);sel=[]
for k,v in pool.items():
    print(k,len(v)); random.shuffle(v); sel+=v[:60]
json.dump(sel,open('sample.json','w'),ensure_ascii=False,indent=0);print(len(sel))
