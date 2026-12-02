import {Eye} from 'lucide-react';

type Props={compact?:boolean;featured?:boolean};

export default function ClientStoryVerifiedViews({compact=false,featured=false}:Props){
	return <p className={`client-story-verified-views${featured?' client-story-verified-views--featured':''}`} aria-label="60,000 or more verified views across all client testimonials">
		<Eye size={featured?18:12} aria-hidden="true"/>
		<strong>60K+</strong>
		<span>{compact?'verified views':featured?'verified views across all client testimonials':'verified testimonial views'}</span>
	</p>;
}
