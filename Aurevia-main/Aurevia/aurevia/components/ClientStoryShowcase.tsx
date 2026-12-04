'use client';

import {useEffect,useRef,useState} from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {ArrowLeft,ArrowRight,ArrowUpRight,ShieldCheck} from 'lucide-react';
import {A11y,EffectFade} from 'swiper/modules';
import {Swiper,SwiperSlide} from 'swiper/react';
import type {Swiper as SwiperInstance} from 'swiper';
import ClientStoryRating from '@/components/ClientStoryRating';
import ClientStoryVerifiedViews from '@/components/ClientStoryVerifiedViews';
import ClientStoryViewCount from '@/components/ClientStoryViewCount';
import ClientStoryViewTracker from '@/components/ClientStoryViewTracker';

type ClientStory={
	id:string;
	displayName:string;
	country:string|null;
	cityOrRegion:string|null;
	title?:string|null;
	quote:string;
	imageUrl:string|null;
	rating?:number|null;
	viewCount?:number|null;
	likeCount?:number|null;
	commentCount?:number|null;
	likedByCurrentUser?:boolean|null;
	interactionsAvailable?:boolean;
	verifiedClientStory?:boolean;
	verifiedCustomer?:boolean;
	externalSource?:string|null;
	externalUrl?:string|null;
	externalVerified?:boolean;
	withdrawalAmount?:string;
	currency?:string;
};

const AUTOPLAY_DELAY_MS=10_000;
const TRANSITION_MS=800;

export default function ClientStoryShowcase(){
	const [stories,setStories]=useState<ClientStory[]>([]);
	const [index,setIndex]=useState(0);
	const [unavailablePortraits,setUnavailablePortraits]=useState<string[]>([]);
	const [loading,setLoading]=useState(true);
	const [error,setError]=useState('');
	const [reloadKey,setReloadKey]=useState(0);
	const [reducedMotion,setReducedMotion]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);
	const swiperRef=useRef<SwiperInstance|null>(null);

	useEffect(()=>{
		const media=window.matchMedia('(prefers-reduced-motion: reduce)');
		const updateMotionPreference=()=>setReducedMotion(media.matches);
		updateMotionPreference();
		media.addEventListener('change',updateMotionPreference);
		let active=true;
		setLoading(true);
		setError('');
		void fetch('/api/client-stories',{cache:'no-store'}).then(async response=>{
			const result=await response.json();
			if(!response.ok)throw new Error(typeof result?.error==='string'?result.error:'Stories unavailable');
			if(!active)return;
			const list:ClientStory[]=Array.isArray(result)?result:[];
			setStories(list);
			setError('');
		}).catch(exception=>{
			if(active)setError(exception instanceof Error?exception.message:'Stories unavailable.');
		}).finally(()=>{if(active)setLoading(false)});
		return ()=>{active=false;media.removeEventListener('change',updateMotionPreference)};
	},[reloadKey]);

	useEffect(()=>{
		if(reducedMotion||stories.length<2)return;
		const timer=window.setInterval(()=>{
			if(document.visibilityState==='visible'){
				const swiper=swiperRef.current;
				if(swiper)swiper.slideNext();
				setIndex(current=>(current+1)%stories.length);
			}
		},AUTOPLAY_DELAY_MS);
		return ()=>window.clearInterval(timer);
	},[reducedMotion,stories.length]);

	const current=stories[index]??null;
	const totalViews=stories.length&&stories.every(story=>typeof story.viewCount==='number')
		?stories.reduce((total,story)=>total+(story.viewCount||0),0)
		:null;
	const move=(direction:-1|1)=>{
		const swiper=swiperRef.current;
		if(!swiper||stories.length<2)return;
		swiper.slideToLoop((swiper.realIndex+direction+stories.length)%stories.length);
	};

	return (
		<section
			className="home-section client-stories-rotator"
			aria-labelledby="client-stories-heading"
		>
			<div className="section-heading">
				<div>
					<p className="eyebrow">CUSTOMER EXPERIENCES</p>
					<h2 id="client-stories-heading">Investment testimonials</h2>
					<p className="section-intro">Published customer experiences, shared with consent.</p>
					<ClientStoryVerifiedViews count={totalViews}/>
				</div>
				<Link className="text-link" href="/client-stories">View all stories <ArrowUpRight size={14}/></Link>
			</div>

			{loading&&<p className="client-stories-empty text-sm" role="status">Loading customer stories…</p>}
			{!loading&&error&&<div className="client-stories-empty flex flex-wrap items-center gap-3 text-sm" role="alert"><span>{error}</span><button type="button" className="btn min-h-10 bg-white/10" onClick={()=>setReloadKey(value=>value+1)}>Retry stories</button></div>}

			{!loading&&!error&&current&&(
				<div className="client-story-carousel" role="region" aria-label="Customer testimonials" aria-roledescription="carousel">
					<Swiper
						modules={[A11y,EffectFade]}
						className="client-story-swiper"
						slidesPerView={1}
						loop={stories.length>1}
						effect="fade"
						fadeEffect={{crossFade:true}}
						speed={reducedMotion?0:TRANSITION_MS}
						a11y={{enabled:true,containerMessage:'Customer testimonials',slideLabelMessage:'Testimonial {{index}} of {{slidesLength}}'}}
						onSwiper={swiper=>{swiperRef.current=swiper}}
						onBeforeDestroy={()=>{swiperRef.current=null}}
						onSlideChange={swiper=>setIndex(swiper.realIndex)}
					>
						{stories.map((story,i)=>(
							<SwiperSlide key={story.id} role="group" aria-roledescription="slide" aria-label={`${i+1} of ${stories.length}`}>
								<article className="client-story-stage card p-5 sm:p-7">
									{i===index&&<ClientStoryViewTracker storyId={story.id}/>}
									<div className="client-story-stage-grid">
										<div className="client-story-stage-portrait">
											<span className="client-story-avatar client-story-avatar-lg client-story-premium-avatar">
												{story.imageUrl&&!unavailablePortraits.includes(story.id)?(
													<Image src={story.imageUrl} alt={`Portrait for ${story.displayName}`} width={160} height={160} unoptimized className="client-story-portrait" onError={()=>setUnavailablePortraits(ids=>ids.includes(story.id)?ids:[...ids,story.id])}/>
												):(
													<span className="client-story-monogram" aria-label={`Initial for ${story.displayName}`}>{story.displayName.trim().charAt(0).toUpperCase()||'?'}</span>
												)}
											</span>
											{(story.verifiedClientStory||story.verifiedCustomer||story.externalVerified)&&<span className="client-story-verified"><ShieldCheck size={14}/> {story.verifiedClientStory?'Verified client story':story.verifiedCustomer?'Verified customer':'Source verified'}</span>}
										</div>
										<div className="client-story-stage-body">
											{story.title&&<p className="eyebrow">{story.title}</p>}
											<ClientStoryRating rating={story.rating} className="client-story-rating client-story-premium-rating"/>
											<ClientStoryViewCount count={story.viewCount??null} className="client-story-view-count"/>
											<blockquote className="client-story-quote whitespace-pre-line break-words">“{story.quote}”</blockquote>
											<div className="mt-5">
												<h3 className="font-semibold text-lg">{story.displayName}</h3>
												{(story.cityOrRegion||story.country)&&<p className="muted text-sm">{[story.cityOrRegion,story.country].filter(Boolean).join(', ')}</p>}
												{story.externalSource&&<p className="mt-1 text-sm muted">Source: {story.externalSource.replaceAll('_',' ')}{story.externalUrl&&<> · <a className="text-link" href={story.externalUrl} target="_blank" rel="noopener noreferrer">Original source <ArrowUpRight size={12} className="inline"/></a></>}</p>}
												{story.withdrawalAmount&&<p className="mt-3 text-sm gold">Verified withdrawal · {Number(story.withdrawalAmount).toLocaleString()} {story.currency}</p>}
											</div>
										</div>
									</div>
								</article>
							</SwiperSlide>
						))}
					</Swiper>
					{stories.length>1&&<div className="client-story-controls">
						<button type="button" className="client-story-nav-btn" aria-label="Previous testimonial" onClick={()=>move(-1)}><ArrowLeft size={16}/></button>
						<div className="client-story-dots" role="group" aria-label="Choose testimonial">
							{stories.map((story,i)=><button key={story.id} type="button" className={`client-story-dot ${i===index?'is-active':''}`} aria-pressed={i===index} aria-label={`Show testimonial ${i+1} of ${stories.length}`} onClick={()=>swiperRef.current?.slideToLoop(i)}/>)}
						</div>
						<button type="button" className="client-story-nav-btn" aria-label="Next testimonial" onClick={()=>move(1)}><ArrowRight size={16}/></button>
						<span className="client-story-count muted text-xs" aria-live="polite">{index+1} / {stories.length}</span>
					</div>}
				</div>
			)}

			{!loading&&!error&&!stories.length&&(
				<div className="client-stories-empty card p-6">
					<span className="client-story-verified"><ShieldCheck size={14}/> Consent-first publication</span>
					<p className="mt-3 max-w-2xl text-sm leading-7 muted">
						No published client stories yet. When administrators publish consented profiles under <strong>Admin → Client stories</strong>, they will rotate here automatically.
					</p>
				</div>
			)}
		</section>
	);
}
