#version 320 es
precision highp float;
in vec3 vNormal;
in vec3 vWorldPosition;
in vec2 vUv;
in vec3 vColor;
uniform vec3 uLightDirection;
uniform sampler2D uNoiseTexture;
uniform sampler2D uNormalTexture;
uniform float uNormalStrength;
uniform int uSurfaceKind;
out vec4 FragColor;
void main() {
    if(uSurfaceKind==5) {
        float ripple=texture(uNoiseTexture,vUv*1.7).r;
        float diffuse=max(dot(normalize(vNormal),normalize(-uLightDirection)),0.0);
        float shimmer=smoothstep(0.70,0.98,ripple)*0.10;
        vec3 water=vColor*(0.82+0.18*ripple)*(0.78+0.22*diffuse);
        water+=vec3(0.07,0.12,0.14)*shimmer;
        FragColor=vec4(water,1.0);
        return;
    }
    if(uSurfaceKind==6) {
        // Far terrain already contains biome-coloured atmospheric fade.
        FragColor=vec4(vColor,1.0);
        return;
    }
    if(uSurfaceKind==4) {
        // Soft elliptical falloff removes the visible billboard edges in the
        // dust trail while retaining lightweight alpha-blended quads.
        vec2 centered=(vUv-vec2(0.5))*2.0;
        float radius=length(centered*vec2(0.88,1.0));
        float edgeFade=1.0-smoothstep(0.52,1.0,radius);
        float heightFade=smoothstep(0.0,0.16,vUv.y)*
            (1.0-0.28*smoothstep(0.62,1.0,vUv.y));
        float alpha=0.66*edgeFade*heightFade;
        if(alpha<0.008) discard;
        FragColor=vec4(vColor,alpha);
        return;
    }
    if(uSurfaceKind==3) {
        FragColor=vec4(vColor,1.0);
        return;
    }
    float grain=texture(uNoiseTexture,vUv).r;
    float detail=0.94+grain*0.10;
    if(uSurfaceKind==1) {
        float leftLane=1.0-smoothstep(0.034,0.055,abs(vUv.x-0.29));
        float rightLane=1.0-smoothstep(0.034,0.055,abs(vUv.x-0.71));
        detail*=1.0-0.12*max(leftLane,rightLane);
    }

    // Build a per-fragment tangent frame from position/UV derivatives. This
    // avoids adding tangent attributes to every streamed low-poly mesh.
    vec3 geometricNormal=normalize(vNormal);
    vec3 dp1=dFdx(vWorldPosition);
    vec3 dp2=dFdy(vWorldPosition);
    vec2 duv1=dFdx(vUv);
    vec2 duv2=dFdy(vUv);
    float determinant=duv1.x*duv2.y-duv1.y*duv2.x;
    // Test the angle between UV gradients, not their absolute screen-space
    // area. A fixed determinant cutoff incorrectly disabled normal mapping
    // over large near-camera terrain triangles, creating a visible texture
    // transition line across the ground.
    float uvGradientArea=length(duv1)*length(duv2);
    float uvOrthogonality=abs(determinant)/max(uvGradientArea,1.0e-20);
    vec3 normal=geometricNormal;
    vec3 tangentRaw=dp1*duv2.y-dp2*duv1.y;
    float tangentLengthSquared=dot(tangentRaw,tangentRaw);
    if(uvGradientArea>1.0e-12 && uvOrthogonality>1.0e-4 &&
       tangentLengthSquared>1.0e-20) {
        vec3 tangent=normalize(tangentRaw);
        tangent=normalize(tangent-geometricNormal*dot(geometricNormal,tangent));
        float orientation=determinant<0.0?-1.0:1.0;
        vec3 bitangent=normalize(cross(geometricNormal,tangent))*orientation;
        vec3 mappedNormal=texture(uNormalTexture,vUv*5.0).xyz*2.0-1.0;
        mappedNormal.xy*=uNormalStrength;
        normal=normalize(mat3(tangent,bitangent,geometricNormal)*normalize(mappedNormal));
    }
    float diffuse=max(dot(normal,normalize(-uLightDirection)),0.0);
    float lighting=0.58+0.42*diffuse;
    FragColor=vec4(vColor*detail*lighting,1.0);
}
