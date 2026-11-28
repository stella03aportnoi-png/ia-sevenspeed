import React,{useEffect,useRef,useState} from "react";
import { supabase } from "./supabase";
const welcome={role:"assistant",content:"Olá, escuderia, Sou a IA oficial da Seven. O que vamos construir hoje?"};
export default function App(){const[session,S]=useState(null),[email,E]=useState(""),[password,P]=useState(""),[mode,M]=useState("login"),[err,Q]=useState(""),[busy,B]=useState(false),[items,I]=useState([]),[active,A]=useState(null),[messages,H]=useState([welcome]),[input,T]=useState(""),[sending,D]=useState(false);const bottom=useRef(null);
useEffect(()=>{supabase.auth.getSession().then(({data})=>S(data.session));const{data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>S(s));return()=>subscription.unsubscribe()},[]);
useEffect(()=>{
  if(bottom.current){
    bottom.current.scrollIntoView({behavior:"smooth"});
  }
},[messages,sending]);
  let cancelled = false;

  async function init(){
    if(!session){
      I([]);
      A(null);
      H([welcome]);
      return;
    }

    try{
      const {data,error} = await supabase
        .from("conversations")
        .select("id,title,updated_at")
        .order("updated_at",{ascending:false});

      if(cancelled) return;

      if(error) throw error;

      I(data || []);

      if(data?.length){
        const {data:conversation,error:openError} = await supabase
          .from("conversations")
          .select("id,title,messages")
          .eq("id",data[0].id)
          .single();

        if(cancelled) return;
        if(openError) throw openError;

        A(conversation.id);
        H(Array.isArray(conversation.messages) && conversation.messages.length
          ? conversation.messages
          : [welcome]);
      }else{
        const {data:created,error:createError} = await supabase
          .from("conversations")
          .insert({
            user_id:session.user.id,
            title:"Nova conversa",
            messages:[welcome]
          })
          .select("id,title,updated_at")
          .single();

        if(cancelled) return;
        if(createError) throw createError;

        I([created]);
        A(created.id);
        H([welcome]);
      }
    }catch(error){
      if(!cancelled) Q("Erro ao carregar conversas: "+error.message);
    }
  }

  init();
  return ()=>{cancelled=true};
},[session]);
useEffect(()=>bottom.current?.scrollIntoView({behavior:"smooth"}),[messages,sending]);
async function load(){const{data,error}=await supabase.from("conversations").select("id,title,updated_at").order("updated_at",{ascending:false});if(error){Q("Erro ao carregar conversas: "+error.message);return}I(data||[]);if(data?.length)open(data[0].id);else create()}
async function open(id){const{data,error}=await supabase.from("conversations").select("id,title,messages").eq("id",id).single();if(error){Q(error.message);return}A(id);H(data.messages?.length?data.messages:[welcome])}
async function create(){const{data,error}=await supabase.from("conversations").insert({user_id:session.user.id,title:"Nova conversa",messages:[welcome]}).select("id,title,updated_at").single();if(error){Q("Não foi possível criar conversa: "+error.message);return}I(p=>[data,...p]);A(data.id);H([welcome])}
async function save(id,all){const first=all.find(x=>x.role==="user")?.content||"Nova conversa",title=first.length>45?first.slice(0,45)+"…":first;const{error}=await supabase.from("conversations").update({title,messages:all,updated_at:new Date().toISOString()}).eq("id",id);if(error)Q("Falha ao salvar histórico: "+error.message);I(p=>p.map(x=>x.id===id?{...x,title,updated_at:new Date().toISOString()}:x).sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at)))}
async function send(e){e?.preventDefault();const text=input.trim();if(!text||sending)return;let id=active;if(!id)return;const prior=messages.filter(x=>["user","assistant"].includes(x.role));const next=[...messages,{role:"user",content:text}];H(next);T("");D(true);Q("");try{const{data:{session:s}}=await supabase.auth.getSession();const r=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+s.access_token},body:JSON.stringify({message:text,history:prior.slice(-20)})});const j=await r.json();if(!r.ok)throw Error(j.error||"Erro ao consultar a IA");const all=[...next,{role:"assistant",content:j.reply}];H(all);await save(id,all)}catch(ex){H(p=>[...p,{role:"assistant",content:"Não consegui responder agora. "+ex.message}])}finally{D(false)}}
async function auth(e){e.preventDefault();B(true);Q("");try{if(mode==="signup"){const{error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:location.origin}});if(error)throw error;Q("Cadastro criado. Confira seu e-mail para confirmar a conta.")}else{const{error}=await supabase.auth.signInWithPassword({email,password});if(error)throw error}}catch(x){Q(x.message)}finally{B(false)}}
async function google(){B(true);Q("");const{error}=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin}});if(error){Q(error.message);B(false)}}
async function remove(id){if(!confirm("Excluir esta conversa?"))return;const{error}=await supabase.from("conversations").delete().eq("id",id);if(error){Q(error.message);return}const rest=items.filter(x=>x.id!==id);I(rest);if(id===active){A(null);H([welcome]);if(rest.length)open(rest[0].id);else create()}}
if(!session)return <main className="auth"><section className="authbox"><div className="car">🏎️</div><h1>IA Oficial Escuderia Seven</h1><p>Entre para conversar com a assistente da escuderia.</p><form onSubmit={auth}><label>E-mail<input type="email" value={email} onChange={e=>E(e.target.value)} required placeholder="seuemail@exemplo.com"/></label><label>Senha<input type="password" value={password} onChange={e=>P(e.target.value)} minLength="6" required placeholder="Mínimo de 6 caracteres"/></label><button className="primary" disabled={busy}>{mode==="login"?"Entrar":"Criar conta"}</button></form><div className="or">ou</div><button className="google" onClick={google} disabled={busy}>G　Continuar com Google</button><p className="switch">{mode==="login"?"Ainda não tem conta?":"Já tem uma conta?"} <button onClick={()=>{M(mode==="login"?"signup":"login");Q("")}}>{mode==="login"?"Criar cadastro":"Entrar"}</button></p>{err&&<p className="error">{err}</p>}</section></main>;
return <div className="shell"><aside className="side"><div className="brand">🏎️ <b>SEVENSPEED</b></div><button className="new" onClick={create}>＋ Nova conversa</button><small>SUAS CONVERSAS</small><nav>{items.map(c=><div className={"item "+(active===c.id?"chosen":"")} key={c.id}><button onClick={()=>open(c.id)}>{c.title}</button><button className="x" onClick={()=>remove(c.id)}>×</button></div>)}</nav><div className="profile"><span>{session.user.email?.[0]?.toUpperCase()}</span><small>{session.user.email}</small><button onClick={()=>supabase.auth.signOut()}>Sair</button></div></aside><main className="main"><header>Assistente oficial da escuderia <span>● ONLINE</span></header><section className="conversation"><div className="inner"><h1>🏎️ IA Oficial Escuderia Seven</h1><p className="intro">Sou a IA da escuderia Seven, estou aqui para te ajudar!</p>{messages.map((m,i)=><article className={"msg "+m.role} key={i}><span className="ico">{m.role==="assistant"?"♙":"●"}</span><div>{m.content}</div></article>)}{sending&&<article className="msg assistant"><span className="ico">♙</span><div className="muted">Preparando uma resposta…</div></article>}<div ref={bottom}/></div></section><form className="composer" onSubmit={send}><input value={input} onChange={e=>T(e.target.value)} placeholder="Qual a dúvida sobre o carro ou regras?" disabled={sending}/><button disabled={sending||!input.trim()}>↑</button></form>{err&&<div className="error toast">{err}</div>}</main></div>}
