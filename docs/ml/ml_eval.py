import json,collections,numpy as np
from sklearn.model_selection import StratifiedKFold,cross_val_predict
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.metrics import accuracy_score,balanced_accuracy_score,confusion_matrix
d=[]
for i in range(4): d+=json.load(open(f'feat{i}.json'))
d=[x for x in d if x['f']]
K=['bpm','fourFloor','backbeat','kickPerBeat','hatsPerBeat','onsetsPerBeat','low','mid','high','sustainLow']
def vec(x):
    f=x['f'];b=f['bpm'];return [f[k] for k in K]+[np.log2(b/100),abs(np.log2(b/ 128)),x['conf']]
X=np.array([vec(x) for x in d]);y=np.array([x['genre'] for x in d])
print('n',len(y),dict(collections.Counter(y)))
fam={'house','techno','drum and bass','hip-hop','dubstep','pop'}
rules=np.array([ (x['est']['name'] if x['est'] else 'none') for x in d])
skf=StratifiedKFold(5,shuffle=True,random_state=0)
res={}
for name,m in [('logreg',make_pipeline(StandardScaler(),LogisticRegression(C=1,max_iter=2000,class_weight='balanced'))),('forest',RandomForestClassifier(300,min_samples_leaf=2,class_weight='balanced',random_state=0))]:
    p=cross_val_predict(m,X,y,cv=skf); res[name]=p
    print(name,'10-class acc %.3f balanced %.3f'%(accuracy_score(y,p),balanced_accuracy_score(y,p)))
# 6 family subset (where rules have a name)
mask=np.isin(y,list(fam));print('6-family subset n',mask.sum())
r=rules[mask];print('rules acc %.3f (none counts wrong)'%accuracy_score(y[mask],r))
for name in res:
    m2=make_pipeline(StandardScaler(),LogisticRegression(C=1,max_iter=2000,class_weight='balanced')) if name=='logreg' else RandomForestClassifier(300,min_samples_leaf=2,class_weight='balanced',random_state=0)
    p=cross_val_predict(m2,X[mask],y[mask],cv=skf);print(name,'6-family acc %.3f balanced %.3f'%(accuracy_score(y[mask],p),balanced_accuracy_score(y[mask],p)))
    labs=sorted(fam);print(labs);print(confusion_matrix(y[mask],p,labels=labs))
# electronic only 5-way house/techno/dnb/dubstep vs rest-of-electronic
