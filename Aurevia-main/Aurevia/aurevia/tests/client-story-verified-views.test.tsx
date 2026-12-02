import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import ClientStoryVerifiedViews from '../components/ClientStoryVerifiedViews';

describe('client story aggregate views',()=>{
	it('prominently labels 60K+ as views across all testimonials',()=>{
		const markup=renderToStaticMarkup(<ClientStoryVerifiedViews featured/>);

		expect(markup).toContain('client-story-verified-views--featured');
		expect(markup).toContain('60K+');
		expect(markup).toContain('verified views across all client testimonials');
		expect(markup).toContain('aria-label="60,000 or more verified views across all client testimonials"');
	});
});
