'use client';

import {type FormEvent,useState} from 'react';
import Link from 'next/link';
import {Heart,MessageCircle,Send} from 'lucide-react';

type Comment={id:string;content:string;createdAt:string;authorLabel:string};
type Props={
	storyId:string;
	likeCount:number|null;
	commentCount:number|null;
	likedByCurrentUser:boolean|null;
	interactionsAvailable:boolean;
	signedIn:boolean;
};

export default function ClientStoryInteractions({
	storyId,likeCount:initialLikeCount,commentCount:initialCommentCount,
	likedByCurrentUser:initialLiked,interactionsAvailable,signedIn,
}:Props){
	const [likeCount,setLikeCount]=useState(initialLikeCount);
	const [liked,setLiked]=useState(initialLiked);
	const [commentCount]=useState(initialCommentCount);
	const [comments,setComments]=useState<Comment[]>([]);
	const [commentsOpen,setCommentsOpen]=useState(false);
	const [commentsLoaded,setCommentsLoaded]=useState(false);
	const [comment,setComment]=useState('');
	const [busy,setBusy]=useState(false);
	const [error,setError]=useState('');
	const [notice,setNotice]=useState('');

	async function toggleLike(){
		if(!signedIn||!interactionsAvailable||liked===null||busy)return;
		setBusy(true);setError('');setNotice('');
		try{
			const response=await fetch(`/api/client-stories/${encodeURIComponent(storyId)}/likes`,{
				method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({liked:!liked}),
			});
			const result=await response.json();
			if(!response.ok)throw new Error(result.error||'Unable to update this like.');
			setLikeCount(result.likeCount);
			setLiked(result.liked);
		}catch(exception){setError(exception instanceof Error?exception.message:'Unable to update this like.');}
		finally{setBusy(false);}
	}

	async function loadComments(){
		setCommentsOpen(true);
		if(commentsLoaded||busy)return;
		setBusy(true);setError('');
		try{
			const response=await fetch(`/api/client-stories/${encodeURIComponent(storyId)}/comments`,{cache:'no-store'});
			const result=await response.json();
			if(!response.ok)throw new Error(result.error||'Unable to load comments.');
			setComments(result.comments);setCommentsLoaded(true);
		}catch(exception){setError(exception instanceof Error?exception.message:'Unable to load comments.');}
		finally{setBusy(false);}
	}

	async function submitComment(event:FormEvent<HTMLFormElement>){
		event.preventDefault();
		if(!signedIn||!comment.trim()||busy)return;
		setBusy(true);setError('');setNotice('');
		try{
			const response=await fetch(`/api/client-stories/${encodeURIComponent(storyId)}/comments`,{
				method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({content:comment}),
			});
			const result=await response.json();
			if(!response.ok)throw new Error(result.error||'Unable to submit your comment.');
			setComment('');
			setNotice(result.message||'Your comment was submitted for administrator review.');
		}catch(exception){setError(exception instanceof Error?exception.message:'Unable to submit your comment.');}
		finally{setBusy(false);}
	}

	return <div className="client-story-interactions">
		<div className="client-story-interaction-actions">
			{signedIn
				?<button className={`client-story-like${liked?' is-liked':''}`} type="button" onClick={()=>void toggleLike()} disabled={!interactionsAvailable||liked===null||busy} aria-pressed={liked===true}>
					<Heart size={16} aria-hidden="true"/><span>{liked?'Liked':'Like'}</span><b>{likeCount===null?'—':likeCount.toLocaleString()}</b>
				</button>
				:<Link className="client-story-like" href="/login"><Heart size={16} aria-hidden="true"/><span>Sign in to like</span><b>{likeCount===null?'—':likeCount.toLocaleString()}</b></Link>}
			<button className="client-story-comment-toggle" type="button" onClick={()=>commentsOpen?setCommentsOpen(false):void loadComments()} disabled={!interactionsAvailable}>
				<MessageCircle size={16} aria-hidden="true"/><span>{commentsOpen?'Hide comments':'Comments'}</span><b>{commentCount===null?'—':commentCount.toLocaleString()}</b>
			</button>
		</div>
		{!interactionsAvailable&&<p className="client-story-interaction-message" role="status">Likes and comments are unavailable until the database interaction migration is applied.</p>}
		{commentsOpen&&interactionsAvailable&&<section className="client-story-comments" aria-label="Approved testimonial comments">
			{error&&<p className="client-story-interaction-message" role="alert">{error}</p>}
			{commentsLoaded&&!comments.length&&<p className="client-story-comments-empty">No approved comments yet.</p>}
			{comments.map(item=><article key={item.id} className="client-story-comment">
				<div><b>{item.authorLabel}</b><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString()}</time></div>
				<p>{item.content}</p>
			</article>)}
			{signedIn
				?<form className="client-story-comment-form" onSubmit={event=>void submitComment(event)}>
					<label className="sr-only" htmlFor={`client-story-comment-${storyId}`}>Write a comment</label>
					<textarea id={`client-story-comment-${storyId}`} maxLength={1000} value={comment} onChange={event=>setComment(event.target.value)} placeholder="Share a respectful comment…" required/>
					<button type="submit" disabled={busy||!comment.trim()}><Send size={14}/><span>Submit for review</span></button>
				</form>
				:<p className="client-story-comments-empty"><Link href="/login">Sign in</Link> to leave a comment. Comments are reviewed before appearing publicly.</p>}
			{notice&&<p className="client-story-interaction-message" role="status">{notice}</p>}
		</section>}
		{error&&!commentsOpen&&<p className="client-story-interaction-message" role="alert">{error}</p>}
	</div>;
}
