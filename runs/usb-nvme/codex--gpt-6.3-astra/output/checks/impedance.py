"""Approximate differential line impedance. Run with Python 3, NumPy and SciPy. Columns are width, lower dielectric thickness, pitch (um) and differential ohms. Fixed odd-mode virtual ground on symmetry axis. See README for limitations."""
import numpy as np,scipy.sparse as sp
def C(w,t,h,pitch,up,air):
 # half-domain odd symmetry in um
 x=np.unique(np.r_[np.arange(0,500,2.5),np.arange(500,1001,10),pitch/2+w/2,pitch/2-w/2])
 y=np.unique(np.r_[-h:0:2.5,0:t:2.5,t,t+10,t+10:up:5,up])
 X,Y=np.meshgrid(x,y)
 f=(X>=pitch/2-w/2)&(X<=pitch/2+w/2)&(Y>=0)&(Y<=t)
 g=(X==0)|(Y==-h)|((Y==up)&(up<600))
 i=np.arange(X.size).reshape(X.shape)
 eps=np.ones(X.shape)
 if not air:
  eps[:]=4.1
  if up>600:eps[Y>=0]=3.6;eps[Y>=t+10]=1
 dx=np.diff(X,axis=1);dy=np.diff(Y,axis=0)
 ex=eps[:-1,:-1]*dy[:,:-1]/dx[:-1]/2
 ey=eps[:-1,:-1]*dx[:-1]/dy[:,:-1]/2
 a=np.r_[i[:,:-1].flatten(),i[:-1].flatten()];b=np.r_[i[:,1:].flatten(),i[1:].flatten()]
 v=np.r_[(np.pad(ex,((0,1),(0,0)))+np.pad(ex,((1,0),(0,0)))).flatten(),(np.pad(ey,((0,0),(1,0)))+np.pad(ey,((0,0),(0,1)))).flatten()]
 m=sp.coo_matrix((np.r_[v,v,-v,-v],(np.r_[a,b,a,b],np.r_[a,b,b,a])),shape=(i.size,i.size)).tocsr()
 q=i[~(g|f)]
 u=f.flatten()*1.
 u[q]=sp.linalg.spsolve(m[q,:][:,q],(-m@u)[q])
 return u@(m@u)*8.854e-12
for w,t,h,up in [(160,35,95,800),(170,35,95,800),(130,35,95,800),(140,18,110,213)]:
 for pitch in (400,500):
  a,b=[C(w,t,h,pitch,up,j) for j in (False,True)]
  print(w,h,pitch,round(2/3e8/np.sqrt(a*b),2),flush=True)
